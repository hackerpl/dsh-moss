/**
 * Lightweight, lazy host-side system telemetry for @hackerpl/dsh-moss.
 *
 * - CPU & MEM are read in-process via node:os (instant, cross-platform).
 * - NET & GPU are collected by a single lazy background helper that starts on
 *   the first snapshot() call and stops automatically after two missed polls
 *   or on dispose(), so there is zero overhead outside the new-session HUD.
 * - Any metric that has not been sampled yet or is unavailable is returned as
 *   null so the HUD never fabricates placeholder numbers.
 */
import os from 'node:os';
import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';

const SAMPLE_INTERVAL_MS = 2_000;
const IDLE_STOP_MS = 2 * SAMPLE_INTERVAL_MS;

const WIN_PS_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$ProgressPreference = 'SilentlyContinue'",
  "while ($true) {",
  "  $rx = 0L; $tx = 0L",
  "  foreach ($nic in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {",
  "    if ($nic.OperationalStatus -eq 'Up' -and $nic.NetworkInterfaceType -ne 'Loopback') {",
  "      $st = $nic.GetIPStatistics()",
  "      if ($st) { $rx += $st.BytesReceived; $tx += $st.BytesSent }",
  "    }",
  "  }",
  "  $gpu = $null",
  "  $rows = Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Property Name,UtilizationPercentage -ErrorAction SilentlyContinue",
  "  if ($rows) {",
  "    $groups = @{}",
  "    foreach ($r in $rows) {",
  "      $n = [string]$r.Name",
  "      if ($n -match '(luid_[^_]+_[^_]+_phys_\\d+).*?(engtype_[^_]+)') {",
  "        $k = $matches[1] + '_' + $matches[2]",
  "        $val = [int]$r.UtilizationPercentage",
  "        if ($groups.ContainsKey($k)) { $groups[$k] += $val } else { $groups[$k] = $val }",
  "      }",
  "    }",
  "    if ($groups.Count -gt 0) {",
  "      $max = 0",
  "      foreach ($v in $groups.Values) { if ($v -gt $max) { $max = $v } }",
  "      $gpu = [Math]::Min(100, [Math]::Max(0, $max))",
  "    }",
  "  }",
  "  $gs = if ($null -eq $gpu) { 'null' } else { [string]$gpu }",
  "  [Console]::Out.WriteLine('{\"rx\":' + $rx + ',\"tx\":' + $tx + ',\"gpu\":' + $gs + '}')",
  "  [Console]::Out.Flush()",
  "  Start-Sleep -Milliseconds 2000",
  "}",
].join('\n');

function clampPct(value) {
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function readCpuTotals() {
  let idle = 0;
  let total = 0;
  const cpus = os.cpus() || [];
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

function readMemPct() {
  const total = os.totalmem();
  if (!(total > 0)) return null;
  const used = total - os.freemem();
  return clampPct((used / total) * 100);
}

function readLinuxNetBytes() {
  try {
    const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n');
    let rx = 0;
    let tx = 0;
    for (const raw of lines) {
      const idx = raw.indexOf(':');
      if (idx < 0) continue;
      const iface = raw.slice(0, idx).trim();
      if (!iface || iface === 'lo') continue;
      const cols = raw.slice(idx + 1).trim().split(/\s+/);
      if (cols.length < 9) continue;
      const r = Number(cols[0]);
      const t = Number(cols[8]);
      if (Number.isFinite(r) && Number.isFinite(t)) {
        rx += r;
        tx += t;
      }
    }
    return { rx, tx };
  } catch {
    return null;
  }
}

export function createTelemetryService() {
  let disposed = false;
  let prevCpu = readCpuTotals();
  let lastCpu = null;
  let lastNet = null;
  let lastGpu = null;
  let prevBytes = null;
  let prevBytesAt = 0;
  let helper = null;
  let helperBuf = '';
  let posixTimer = null;
  let idleTimer = null;
  let nvidiaMissing = false;

  function updateCpu() {
    const now = readCpuTotals();
    const dTotal = now.total - prevCpu.total;
    const dIdle = now.idle - prevCpu.idle;
    if (dTotal > 0) {
      lastCpu = clampPct(((dTotal - dIdle) / dTotal) * 100);
      prevCpu = now;
    }
    return lastCpu;
  }

  function applySample(rx, tx, gpu) {
    const now = Date.now();
    if (Number.isFinite(rx) && Number.isFinite(tx) && rx >= 0 && tx >= 0) {
      if (prevBytes && now > prevBytesAt) {
        const dt = (now - prevBytesAt) / 1000;
        const dBytes = (rx - prevBytes.rx) + (tx - prevBytes.tx);
        if (dt > 0.1 && dBytes >= 0) {
          lastNet = Math.max(0, (dBytes * 8) / dt / 1_000_000);
        }
      }
      prevBytes = { rx, tx };
      prevBytesAt = now;
    }
    if (gpu === null || Number.isFinite(gpu)) {
      lastGpu = gpu === null ? null : clampPct(gpu);
    }
  }

  function pollNvidia(onDone) {
    if (nvidiaMissing || disposed) return onDone(null);
    try {
      execFile('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
        { timeout: 1500, windowsHide: true }, (err, stdout) => {
          if (err) {
            if (err.code === 'ENOENT') nvidiaMissing = true;
            return onDone(null);
          }
          const vals = String(stdout || '').trim().split(/\r?\n/)
            .map((line) => Number(line.trim()))
            .filter((n) => Number.isFinite(n));
          if (!vals.length) return onDone(null);
          onDone(clampPct(Math.max(...vals)));
        });
    } catch {
      nvidiaMissing = true;
      onDone(null);
    }
  }

  function stopCollector() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (posixTimer) { clearInterval(posixTimer); posixTimer = null; }
    if (helper) {
      const child = helper;
      helper = null;
      helperBuf = '';
      try { child.kill(); } catch {}
    }
    prevBytes = null;
    prevBytesAt = 0;
  }

  function startWinCollector() {
    if (helper || disposed) return;
    try {
      const encoded = Buffer.from(WIN_PS_SCRIPT, 'utf16le').toString('base64');
      const child = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-EncodedCommand', encoded,
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      helper = child;
      helperBuf = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        if (helper !== child || disposed) return;
        helperBuf += chunk;
        let nl;
        while ((nl = helperBuf.indexOf('\n')) >= 0) {
          const line = helperBuf.slice(0, nl).trim();
          helperBuf = helperBuf.slice(nl + 1);
          if (!line.startsWith('{')) continue;
          try {
            const parsed = JSON.parse(line);
            applySample(parsed.rx, parsed.tx, parsed.gpu);
          } catch {}
        }
        if (helperBuf.length > 8192) helperBuf = '';
      });
      child.on('error', () => { if (helper === child) helper = null; });
      child.on('exit', () => { if (helper === child) helper = null; });
    } catch {
      helper = null;
    }
  }

  function startPosixCollector() {
    if (posixTimer || disposed) return;
    const tick = () => {
      if (disposed) return;
      const net = process.platform === 'linux' ? readLinuxNetBytes() : null;
      pollNvidia((gpu) => {
        if (disposed) return;
        if (net) applySample(net.rx, net.tx, gpu);
        else if (gpu !== null) lastGpu = gpu;
      });
    };
    tick();
    posixTimer = setInterval(tick, SAMPLE_INTERVAL_MS);
    if (typeof posixTimer.unref === 'function') posixTimer.unref();
  }

  function touchCollector() {
    if (process.platform === 'win32') startWinCollector();
    else startPosixCollector();
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(stopCollector, IDLE_STOP_MS);
    idleTimer.unref?.();
  }

  function snapshot() {
    if (disposed) return { cpu: null, gpu: null, mem: null, netMbps: null, ts: Date.now() };
    touchCollector();
    return {
      cpu: updateCpu(),
      gpu: lastGpu,
      mem: readMemPct(),
      netMbps: lastNet === null ? null : Math.round(lastNet * 10) / 10,
      ts: Date.now(),
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopCollector();
  }

  return { snapshot, dispose };
}
