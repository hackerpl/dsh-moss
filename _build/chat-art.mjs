/**
 * Cut decorative layers from the supplied Inkscape canvas at build time.
 * Keep labels, controls, messages, scrollbar and statistics out of the art.
 * Each SVG has its own viewport/paint servers, so resizing one piece never
 * stretches the lens or introduces IDs into the host document.
 */
export function chatArt(source) {
  // Keep the PNG as an ordinary CSS image (large CSS variables are capped in
  // Chromium). The source SVG already embeds 赤焰机械之眼.png losslessly.
  const photo = source.match(/<image id="red-optical-camera"[^>]*href="(data:image\/png;base64,[^"]+)"/)?.[1];
  if (!photo) throw Error('[moss-build] missing red-optical-camera in MOSS-550W-V2.svg');
  const svg = source.replace(photo, '');
  const defs = [...svg.matchAll(/<(linearGradient|radialGradient|pattern) id="([^"]+)".*?<\/\1>/gs)];
  function part(start, end) {
    const a = svg.indexOf(start);
    const b = svg.indexOf(end, a + start.length);
    if (a < 0 || b < 0) throw Error(`[moss-build] missing artwork boundary: ${a < 0 ? start : end}`);
    return svg.slice(a, b);
  }

  function art(viewBox, shapes) {
    if (/<(?:text|image|script)\b/.test(shapes)) throw Error('[moss-build] unexpected content in ' + viewBox);
    const paints = defs.filter(([, , id]) => shapes.includes(`url(#${id})`)).map(([def]) => def).join('');
    const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" preserveAspectRatio="none"><defs>${paints}</defs>${shapes}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(xml)}")`;
  }

  const aperture = '0 0 815 1080';
  const overlay = part('<rect x="-106"', '</g>') + part('<ellipse cx="407.05"', '</g>');
  const alloy = part('<path d="M752 -5', '<path d="M825 126');
  const glass = part('<path d="M825 126', '<path d="M1897 160') +
    part('<path d="M1827 852', '<path d="M839 264');
  const layers = {
    index: art(aperture, part('<g id="index-ring"', '<ellipse cx="407.05"')),
    seam: art('700 0 120 1080', alloy),
    panel: art('815 0 1105 1080', alloy),
    glass: art('819 104 1086 759', glass),
    title: art('787 0 1109 81', part('<path d="M789 0', '<path d="M832 28')),
    tabs: art('802 81 1099 62', part('<path d="M819 83', '<path d="M828 89')),
    active: art('807 88 141 48', part('<path d="M828 89', '<text')),
    tray: art('790 866 1119 161', part('<path d="M792 891', '<text')),
    foot: art('880 1070 912 10', part('<path d="M880 1079', '</g>')),
  };

  // Share only chrome. Keep camera and composer layers local to active chats.
  const vars = names => names.map(name => `--moss-${name}-art: ${layers[name]};`).join('\n');
  return `
    :root {
      ${vars(['glass', 'title', 'active'])}
    }
    .sGmPkG_root[data-moss-chat] {
      ${vars(['index', 'seam', 'panel', 'tabs', 'tray', 'foot'])}
    }
    .sGmPkG_root[data-moss-view] {
      ${vars(['panel', 'tabs', 'tray', 'foot'])}
    }
    [data-moss-chat="split"] .moss-chat-camera::before {
      background-image: ${art(aperture, overlay)}, url("${photo}");
    }
  `;
}
