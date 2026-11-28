export const clearance = 9;

export const leads = [
  {
    id: 'a', color: '#81efd1', base: { x: 112, y: 278 }, park: { x: 221, y: 176 },
    direct: { x: 268, y: 145 }, alternate: { x: 333, y: 103 }, target: { x: 383, y: 227 },
  },
  {
    id: 'b', color: '#9bbfff', base: { x: 728, y: 278 }, park: { x: 619, y: 176 },
    direct: { x: 566, y: 156 }, target: { x: 473, y: 249 },
  },
];

export function entryFor(lead, alternate) {
  return alternate && lead.alternate ? lead.alternate : lead.direct;
}

export function checkRoute(entry, target, obstacle) {
  const dx = target.x - entry.x;
  const dy = target.y - entry.y;
  const along = ((obstacle.x - entry.x) * dx + (obstacle.y - entry.y) * dy) / (dx * dx + dy * dy);
  const nearest = interpolate(entry, target, Math.max(0, Math.min(1, along)));
  return Math.hypot(obstacle.x - nearest.x, obstacle.y - nearest.y) > obstacle.radius + clearance;
}

function interpolate(from, to, fraction) {
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makePhantom() {
  const texture = document.createElement('canvas');
  texture.width = 840;
  texture.height = 440;
  const ctx = texture.getContext('2d');

  ctx.fillStyle = '#10101a';
  ctx.shadowColor = '#000c';
  ctx.shadowBlur = 38;
  ctx.beginPath();
  ctx.ellipse(420, 236, 169, 160, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  for (const side of [-1, 1]) {
    const random = seededRandom(side === -1 ? 412 : 662);
    ctx.save();
    ctx.translate(420, 221);
    ctx.scale(side, 1);
    const lobe = new Path2D();
    lobe.moveTo(9, -142);
    lobe.bezierCurveTo(32, -173, 98, -153, 122, -119);
    lobe.bezierCurveTo(167, -97, 178, -33, 173, 7);
    lobe.bezierCurveTo(175, 55, 149, 98, 117, 120);
    lobe.bezierCurveTo(85, 151, 30, 160, 13, 139);
    lobe.bezierCurveTo(0, 126, 7, 91, 5, 64);
    lobe.bezierCurveTo(13, 21, 1, -27, 7, -58);
    lobe.bezierCurveTo(2, -95, 4, -127, 9, -142);
    lobe.closePath();

    const surface = ctx.createRadialGradient(67, -59, 8, 91, 13, 168);
    surface.addColorStop(0, '#bfa49f');
    surface.addColorStop(.45, '#a58587');
    surface.addColorStop(.8, '#6a515e');
    surface.addColorStop(1, '#342b3c');
    ctx.fillStyle = surface;
    ctx.fill(lobe);
    ctx.clip(lobe);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let stripe = 0; stripe < 17; stripe++) {
      for (let section = 0; section < 4; section++) {
        const x = stripe * 11 + random() * 11 - 10;
        const y = -168 + section * 81 + random() * 30;
        const run = 50 + random() * 47;
        const direction = random() > .49 ? 1 : -1;
        const groove = (offset) => {
          ctx.beginPath();
          ctx.moveTo(x + offset, y);
          ctx.bezierCurveTo(x + direction * 37 + offset, y + run * .21, x - direction * 32 + offset,
            y + run * .43, x + direction * 12 + offset, y + run * .62);
          ctx.bezierCurveTo(x + direction * 34 + offset, y + run * .79, x - direction * 17 + offset,
            y + run * .9, x + offset, y + run);
        };
        groove(2);
        ctx.strokeStyle = '#efc6add0';
        ctx.globalAlpha = .23 + random() * .2;
        ctx.lineWidth = 6;
        ctx.stroke();
        groove(0);
        ctx.strokeStyle = '#4f3546';
        ctx.globalAlpha = .24 + random() * .25;
        ctx.lineWidth = 2 + random() * 2;
        ctx.stroke();
      }
    }

    for (let dot = 0; dot < 4600; dot++) {
      ctx.fillStyle = dot % 2 === 0 ? '#111623' : '#ffe1c6';
      ctx.globalAlpha = random() * .16;
      ctx.fillRect(random() * 190, random() * 330 - 168, 1 + random(), 1);
    }
    ctx.globalAlpha = 1;
    const gloss = ctx.createLinearGradient(0, -170, 55, 160);
    gloss.addColorStop(0, '#f6d4bf35');
    gloss.addColorStop(.45, '#e8d4ce00');
    gloss.addColorStop(1, '#11182c52');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, -170, 185, 330);
    ctx.strokeStyle = '#f3c6b586';
    ctx.lineWidth = 2;
    ctx.stroke(lobe);
    ctx.restore();
  }

  return texture;
}

function line(ctx, from, to, color, width) {
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function circle(ctx, position, radius, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(position.x, position.y, radius, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function label(ctx, x, y, text, color, size) {
  ctx.font = '650 ' + size + 'px Menlo, Consolas, monospace';
  const width = ctx.measureText(text).width;
  ctx.fillStyle = '#0a1320f0';
  ctx.strokeStyle = color + '64';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x - 6, y - size - 2, width + 12, size + 9, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 2);
}

function paintObstacle(ctx, obstacle) {
  ctx.setLineDash([3, 4]);
  circle(ctx, obstacle, obstacle.radius + clearance, '#ff9e7130', '#ffad88dc', 1.4);
  ctx.setLineDash([]);
  ctx.save();
  circle(ctx, obstacle, obstacle.radius, '#813732c8', '#ffb297');
  ctx.clip();
  for (let offset = -40; offset < 40; offset += 6) {
    line(ctx, { x: obstacle.x + offset, y: obstacle.y - 21 },
      { x: obstacle.x + offset + 42, y: obstacle.y + 21 }, '#ff997777', 1);
  }
  ctx.restore();
}

function paintRoute(ctx, lead, entry, status, travel) {
  const color = status === 'blocked' ? '#ff9b82' : lead.color;
  const reached = travel === 1;
  ctx.lineCap = 'round';
  line(ctx, entry, lead.target, '#08121cdd', 6);
  ctx.setLineDash(status === 'clear' ? [] : [5, 4]);
  line(ctx, entry, lead.target, color, 2.2);
  ctx.setLineDash([]);
  if (travel > 0) {
    const tip = interpolate(entry, lead.target, travel);
    line(ctx, entry, tip, lead.color + '60', 8);
    line(ctx, entry, tip, '#efffff', 1.6);
  }
  circle(ctx, entry, 5, '#101d2a', color, 2);
  circle(ctx, lead.target, 13, reached ? lead.color + '66' : '#101929b0', color + 'c4');
  circle(ctx, lead.target, 4, reached ? '#f2ffff' : '#101929', color, 2);
  if (reached) circle(ctx, lead.target, 18, null, lead.color + '75');
}

function paintArm(ctx, lead, tip, moving) {
  const direction = lead.id === 'a' ? 1 : -1;
  const shoulder = { x: lead.base.x + direction * 49, y: lead.base.y - 105 };
  const elbow = { x: (shoulder.x + tip.x) / 2 + direction * 17, y: Math.min(shoulder.y, tip.y) - 26 };
  const wrist = interpolate(elbow, tip, .83);

  ctx.lineCap = 'round';
  ctx.shadowColor = '#000c';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  circle(ctx, lead.base, 34, '#0c1520', '#556b82', 1.3);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const base = ctx.createRadialGradient(lead.base.x - 7, lead.base.y - 10, 1, lead.base.x, lead.base.y, 31);
  base.addColorStop(0, '#445c70');
  base.addColorStop(.64, '#233447');
  base.addColorStop(1, '#111e2d');
  circle(ctx, lead.base, 30, base, '#8299ac70', 1.2);
  circle(ctx, lead.base, 23, '#0d1824', lead.color + '9c', 1.2);
  circle(ctx, lead.base, 15, '#324c5f', '#668399', 1.5);
  for (const offset of [-1, 1]) {
    circle(ctx, { x: lead.base.x + offset * 19, y: lead.base.y + 19 }, 2, '#8fa4b455', '#09141e');
  }
  const sections = [[lead.base, shoulder, 25], [shoulder, elbow, 20], [elbow, wrist, 13]];
  for (const [from, to, width] of sections) {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const crossX = (to.y - from.y) * width / (2 * length);
    const crossY = (from.x - to.x) * width / (2 * length);
    const metal = ctx.createLinearGradient(from.x - crossX, from.y - crossY, from.x + crossX, from.y + crossY);
    metal.addColorStop(0, '#18273a');
    metal.addColorStop(.3, '#526a81');
    metal.addColorStop(.52, '#41586e');
    metal.addColorStop(.84, '#23374c');
    metal.addColorStop(1, '#0f1a29');
    line(ctx, from, to, '#070f19', width + 6);
    line(ctx, from, to, '#7893a768', width + 2);
    line(ctx, from, to, metal, width);
    line(ctx, from, to, lead.color + (moving ? 'ac' : '63'), 1.6);
  }
  for (const [joint, radius] of [[shoulder, 14], [elbow, 11], [wrist, 7]]) {
    circle(ctx, joint, radius, '#111f2f', '#607f96', 2);
    circle(ctx, joint, radius - 3, '#1c2d40', '#0d1928');
    circle(ctx, joint, radius * .43, '#375469', lead.color + 'b0');
  }
  line(ctx, wrist, tip, '#102030', 8);
  line(ctx, wrist, tip, '#a2bed1', 4);
  line(ctx, wrist, tip, lead.color, 1.6);
  if (moving) circle(ctx, tip, 9, lead.color + '55', lead.color + '88');
  circle(ctx, tip, 3.5, lead.color, '#0d1b29', 1.5);
}

function armTip(lead, entry, motion) {
  const progress = Math.max(0, Math.min(1, motion));
  const eased = progress * progress * (3 - 2 * progress);
  if (eased < .53) return { tip: interpolate(lead.park, entry, eased / .53), travel: 0 };
  const travel = (eased - .53) / .47;
  return { tip: interpolate(entry, lead.target, travel), travel };
}

export function mountScene(canvas, readState) {
  const ctx = canvas.getContext('2d');
  const phantom = new Image();
  let fallback;

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const background = ctx.createRadialGradient(width * .5, height * .53, 0, width * .5, height * .53, width * .7);
    background.addColorStop(0, '#223c4e');
    background.addColorStop(.5, '#122335');
    background.addColorStop(1, '#09121e');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    for (let x = (width / 2) % 28; x < width; x += 28) {
      line(ctx, { x, y: 0 }, { x, y: height }, '#6882a31a', 1);
    }
    for (let y = (height / 2) % 28; y < height; y += 28) {
      line(ctx, { x: 0, y }, { x: width, y }, '#6882a31a', 1);
    }

    const { obstacle, alternate, results, motion, activeArms, view } = readState();
    ctx.save();
    const scale = Math.min(width / 790, height / 418);
    const labelSize = Math.max(10.5, 8.5 / scale);
    ctx.translate(width / 2, height / 2 + 1);
    ctx.scale(scale, scale);
    if (view === 'oblique') ctx.transform(1, -.08, -.25, .73, 0, 0);
    ctx.translate(-420, -220);

    ctx.setLineDash([3, 5]);
    line(ctx, { x: 420, y: 33 }, { x: 420, y: 411 }, '#a5bbd64d', 1);
    line(ctx, { x: 138, y: 220 }, { x: 702, y: 220 }, '#a5bbd64d', 1);
    ctx.setLineDash([]);
    circle(ctx, { x: 420, y: 221 }, 201, '#08152242', '#8eb3ca23');
    circle(ctx, { x: 420, y: 221 }, 195, null, '#6e91a833');
    for (let index = 0; index < 32; index++) {
      const angle = index * Math.PI / 16;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      line(ctx, { x: 420 + 201 * dx, y: 221 + 201 * dy },
        { x: 420 + 205 * dx, y: 221 + 205 * dy }, '#89acc351', 1);
    }
    if (phantom.naturalWidth) {
      ctx.save();
      ctx.shadowColor = '#000b';
      ctx.shadowBlur = 22 * scale;
      ctx.shadowOffsetY = 11 * scale;
      ctx.filter = 'brightness(.86) saturate(.94)';
      ctx.drawImage(phantom, 244, 51, 352, 337);
      ctx.restore();
    } else {
      fallback ??= makePhantom();
      ctx.drawImage(fallback, 0, 0);
    }
    paintObstacle(ctx, obstacle);

    for (const lead of leads) {
      const entry = entryFor(lead, alternate);
      const { tip, travel } = armTip(lead, entry, motion[lead.id]);
      paintRoute(ctx, lead, entry, results?.[lead.id], travel);
      paintArm(ctx, lead, tip, activeArms.includes(lead.id));
    }
    for (const lead of leads) {
      label(ctx, lead.base.x - labelSize * 1.55, lead.base.y + 50, 'ARM ' + lead.id.toUpperCase(), lead.color, labelSize);
      const targetLabel = lead.id === 'a'
        ? { x: lead.target.x - labelSize * 2.4, y: lead.target.y + 35 }
        : { x: lead.target.x + 12, y: lead.target.y + 22 };
      label(ctx, targetLabel.x, targetLabel.y, 'TARGET ' + lead.id.toUpperCase(), lead.color, labelSize);
    }
    const obstacleLabelX = obstacle.x - Math.max(93, labelSize * 5.8 + 26);
    const obstacleLabelY = obstacle.y + 10;
    label(ctx, obstacleLabelX, obstacleLabelY, 'OBSTACLE', '#ffad97', labelSize);
    line(ctx, { x: obstacleLabelX + ctx.measureText('OBSTACLE').width + 7, y: obstacleLabelY - 2 },
      { x: obstacle.x - obstacle.radius - clearance, y: obstacle.y + 3 }, '#ffad9794', 1);
    ctx.restore();

    ctx.strokeStyle = '#738da773';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(18, height - 29);
    ctx.lineTo(18, height - 22);
    ctx.lineTo(84, height - 22);
    ctx.lineTo(84, height - 29);
    ctx.stroke();
    ctx.fillStyle = '#9fb2c4';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('MODEL GRID', 18, height - 8);
  }

  phantom.addEventListener('load', draw);
  phantom.src = new URL('./phantom.webp', import.meta.url).href;
  new ResizeObserver(draw).observe(canvas);
  draw();
  return draw;
}
