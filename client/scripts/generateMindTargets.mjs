import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as msgpack from '@msgpack/msgpack';
import { CompilerBase } from '../node_modules/mind-ar/src/image-target/compiler-base.js';
import { buildTrackingImageList } from '../node_modules/mind-ar/src/image-target/image-list.js';
import { extractTrackingFeatures } from '../node_modules/mind-ar/src/image-target/tracker/extract-utils.js';
import '../node_modules/mind-ar/src/image-target/detector/kernels/cpu/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_ROOT = path.resolve(__dirname, '..');
const IMAGES_DIR = path.join(CLIENT_ROOT, 'public', 'markers', 'images');
const TARGETS_DIR = path.join(CLIENT_ROOT, 'public', 'markers', 'targets');

const SIZE = 768;

class NodeMindCompiler extends CompilerBase {
  createProcessCanvas(img) {
    return {
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => ({ data: img.rgba }),
      }),
    };
  }

  compileTrack({ progressCallback, targetImages, basePercent }) {
    return new Promise((resolve) => {
      const percentPerImage = (100 - basePercent) / targetImages.length;
      let percent = 0;
      const list = [];
      for (let i = 0; i < targetImages.length; i += 1) {
        const targetImage = targetImages[i];
        const imageList = buildTrackingImageList(targetImage);
        const percentPerAction = percentPerImage / imageList.length;
        const trackingData = extractTrackingFeatures(imageList, () => {
          percent += percentPerAction;
          progressCallback(basePercent + percent);
        });
        list.push(trackingData);
      }
      resolve(list);
    });
  }
}

// --- Pure-JS PNG encoder (RGBA -> PNG) ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const pngChunk = (type, data) => {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
};

const encodePng = (width, height, rgba) => {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, rowStart + 1);
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

// --- Deterministic drawing helpers for feature-rich, asymmetric expedition markers ---
const createCanvasBuffer = (size, bg) => {
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    const idx = i * 4;
    rgba[idx] = bg[0];
    rgba[idx + 1] = bg[1];
    rgba[idx + 2] = bg[2];
    rgba[idx + 3] = 255;
  }
  return rgba;
};

const blendPixel = (rgba, size, x, y, color, alpha = 1) => {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= size || yi >= size) return;
  const idx = (yi * size + xi) * 4;
  const a = Math.max(0, Math.min(1, alpha));
  rgba[idx] = Math.round(rgba[idx] * (1 - a) + color[0] * a);
  rgba[idx + 1] = Math.round(rgba[idx + 1] * (1 - a) + color[1] * a);
  rgba[idx + 2] = Math.round(rgba[idx + 2] * (1 - a) + color[2] * a);
  rgba[idx + 3] = 255;
};

const fillCircle = (rgba, size, cx, cy, r, color) => {
  const r2 = r * r;
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(size - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(size - 1, Math.ceil(cy + r));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        blendPixel(rgba, size, x, y, color, 1);
      }
    }
  }
};

const drawThickLine = (rgba, size, x0, y0, x1, y1, thickness, color) => {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  const r = thickness / 2;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    fillCircle(rgba, size, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, color);
  }
};

const fillPolygon = (rgba, size, points, color) => {
  let minY = size;
  let maxY = 0;
  for (const [, py] of points) {
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  minY = Math.max(0, Math.floor(minY));
  maxY = Math.min(size - 1, Math.ceil(maxY));

  for (let y = minY; y <= maxY; y += 1) {
    const intersections = [];
    for (let i = 0; i < points.length; i += 1) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const x = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1);
        intersections.push(x);
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i < intersections.length; i += 2) {
      const startX = Math.max(0, Math.floor(intersections[i]));
      const endX = Math.min(size - 1, Math.ceil(intersections[i + 1] ?? intersections[i]));
      for (let x = startX; x <= endX; x += 1) {
        blendPixel(rgba, size, x, y, color, 1);
      }
    }
  }
};

const mulberry32 = (seed) => {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const drawAsymmetricFrame = (rgba, size, ink, accent, seed) => {
  const rand = mulberry32(seed);
  // Outer expedition frame with irregular tick marks (breaks rotational symmetry)
  const pad = 28;
  drawThickLine(rgba, size, pad, pad, size - pad, pad, 8, ink);
  drawThickLine(rgba, size, size - pad, pad, size - pad, size - pad, 8, ink);
  drawThickLine(rgba, size, size - pad, size - pad, pad, size - pad, 8, ink);
  drawThickLine(rgba, size, pad, size - pad, pad, pad, 8, ink);

  // Asymmetric corner ornaments
  fillPolygon(
    rgba,
    size,
    [
      [pad, pad],
      [pad + 95, pad],
      [pad, pad + 65],
    ],
    accent
  );
  fillCircle(rgba, size, size - pad - 42, pad + 42, 26, ink);
  fillPolygon(
    rgba,
    size,
    [
      [size - pad, size - pad],
      [size - pad - 110, size - pad],
      [size - pad - 40, size - pad - 90],
    ],
    ink
  );
  // Bottom-left stepped bracket
  drawThickLine(rgba, size, pad + 20, size - pad - 20, pad + 115, size - pad - 20, 12, accent);
  drawThickLine(rgba, size, pad + 20, size - pad - 20, pad + 20, size - pad - 95, 12, accent);

  // High-contrast non-uniform perimeter feature dots/shards for scale-invariant keypoints
  for (let i = 0; i < 65; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = 265 + rand() * 88;
    const cx = size / 2 + Math.cos(angle) * dist;
    const cy = size / 2 + Math.sin(angle) * dist;
    const r = 4 + rand() * 11;
    if (rand() > 0.45) {
      fillCircle(rgba, size, cx, cy, r, rand() > 0.5 ? ink : accent);
    } else {
      const a0 = rand() * Math.PI * 2;
      fillPolygon(
        rgba,
        size,
        [
          [cx + Math.cos(a0) * r * 1.6, cy + Math.sin(a0) * r * 1.6],
          [cx + Math.cos(a0 + 2.1) * r * 1.3, cy + Math.sin(a0 + 2.1) * r * 1.3],
          [cx + Math.cos(a0 + 4.3) * r * 1.4, cy + Math.sin(a0 + 4.3) * r * 1.4],
        ],
        rand() > 0.5 ? ink : accent
      );
    }
  }
};

const generateMarkerM001 = () => {
  // Theme: Canopy Compass & Owl Crest (Warm parchment + Deep Pine + Burnt Ochre)
  const parchment = [244, 239, 224];
  const ink = [19, 42, 34];
  const ochre = [196, 98, 28];
  const sage = [58, 110, 88];
  const rgba = createCanvasBuffer(SIZE, parchment);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  drawAsymmetricFrame(rgba, SIZE, ink, ochre, 1001);

  // Irregular compass rays (non-uniform lengths so orientation is unique)
  const rayLengths = [230, 145, 195, 130, 245, 160, 210, 125, 220, 150, 185, 140];
  for (let i = 0; i < rayLengths.length; i += 1) {
    const a = (i / rayLengths.length) * Math.PI * 2 + 0.14;
    const len = rayLengths[i];
    const spread = 0.09;
    fillPolygon(
      rgba,
      SIZE,
      [
        [cx, cy],
        [cx + Math.cos(a - spread) * (len * 0.45), cy + Math.sin(a - spread) * (len * 0.45)],
        [cx + Math.cos(a) * len, cy + Math.sin(a) * len],
        [cx + Math.cos(a + spread) * (len * 0.45), cy + Math.sin(a + spread) * (len * 0.45)],
      ],
      i % 2 === 0 ? sage : ochre
    );
  }

  // Central Owl Crest silhouette + high-contrast feather & eye features
  fillCircle(rgba, SIZE, cx, cy + 12, 112, ink);
  fillCircle(rgba, SIZE, cx, cy + 28, 76, parchment);
  // Horn tufts
  fillPolygon(rgba, SIZE, [[cx - 96, cy - 68], [cx - 42, cy - 125], [cx - 18, cy - 55]], ink);
  fillPolygon(rgba, SIZE, [[cx + 96, cy - 68], [cx + 42, cy - 125], [cx + 18, cy - 55]], ink);
  // Eyes + beak
  fillCircle(rgba, SIZE, cx - 38, cy - 14, 28, ochre);
  fillCircle(rgba, SIZE, cx + 38, cy - 14, 28, ochre);
  fillCircle(rgba, SIZE, cx - 38, cy - 14, 12, ink);
  fillCircle(rgba, SIZE, cx + 38, cy - 14, 12, ink);
  fillPolygon(rgba, SIZE, [[cx - 14, cy + 4], [cx + 14, cy + 4], [cx, cy + 32]], ink);
  // Asymmetric chest chevrons
  for (let r = 0; r < 4; r += 1) {
    const yOff = 48 + r * 20;
    drawThickLine(rgba, SIZE, cx - 44 + r * 6, cy + yOff, cx, cy + yOff + 14, 7, ink);
    drawThickLine(rgba, SIZE, cx + 44 - r * 6, cy + yOff, cx, cy + yOff + 14, 7, ink);
  }

  // Unique M001 asymmetric bar signature top-left
  for (let b = 0; b < 5; b += 1) {
    drawThickLine(rgba, SIZE, 145 + b * 24, 72, 145 + b * 24, 96 + (b % 3) * 14, 10, ink);
  }

  return rgba;
};

const generateMarkerM002 = () => {
  // Theme: Alpine Stag & Topographic Contour Crest (Crisp Ivory + Slate Navy + Crimson)
  const ivory = [245, 246, 250];
  const navy = [20, 33, 61];
  const crimson = [188, 44, 58];
  const steel = [72, 104, 142];
  const rgba = createCanvasBuffer(SIZE, ivory);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  drawAsymmetricFrame(rgba, SIZE, navy, crimson, 2002);

  // Asymmetric topographic ridge lines
  const rand = mulberry32(409);
  for (let band = 0; band < 7; band += 1) {
    const baseY = 175 + band * 68;
    let prevX = 76;
    let prevY = baseY + (rand() - 0.5) * 35;
    for (let step = 1; step <= 9; step += 1) {
      const nx = 76 + step * 68;
      const ny = baseY + Math.sin(step * 0.9 + band) * 28 + (rand() - 0.5) * 24;
      drawThickLine(rgba, SIZE, prevX, prevY, nx, ny, band % 2 === 0 ? 7 : 5, band % 3 === 0 ? crimson : steel);
      prevX = nx;
      prevY = ny;
    }
  }

  // Alpine mountain peaks behind stag
  fillPolygon(rgba, SIZE, [[110, 560], [260, 215], [405, 560]], navy);
  fillPolygon(rgba, SIZE, [[305, 560], [495, 165], [655, 560]], steel);
  fillPolygon(rgba, SIZE, [[235, 275], [260, 215], [295, 285]], ivory);
  fillPolygon(rgba, SIZE, [[460, 235], [495, 165], [538, 245]], ivory);

  // Foreground Stag Emblem & Antlers
  fillCircle(rgba, SIZE, cx, cy + 88, 72, ivory);
  fillPolygon(rgba, SIZE, [[cx - 56, cy + 150], [cx - 32, cy + 40], [cx + 32, cy + 40], [cx + 56, cy + 150]], navy);
  fillPolygon(rgba, SIZE, [[cx - 24, cy + 54], [cx, cy + 12], [cx + 24, cy + 54], [cx, cy + 82]], crimson);
  // Branching asymmetric antlers
  drawThickLine(rgba, SIZE, cx - 14, cy + 20, cx - 95, cy - 88, 12, navy);
  drawThickLine(rgba, SIZE, cx - 55, cy - 34, cx - 125, cy - 30, 9, navy);
  drawThickLine(rgba, SIZE, cx - 72, cy - 58, cx - 64, cy - 126, 9, crimson);
  drawThickLine(rgba, SIZE, cx + 14, cy + 20, cx + 108, cy - 75, 12, navy);
  drawThickLine(rgba, SIZE, cx + 62, cy - 28, cx + 135, cy - 18, 9, navy);
  drawThickLine(rgba, SIZE, cx + 82, cy - 50, cx + 92, cy - 118, 9, crimson);

  return rgba;
};

const generateMarkerM003 = () => {
  // Theme: Reef Nautilus & Tidal Astrolabe (Sandstone + Deep Teal + Coral Gold)
  const sand = [242, 236, 226];
  const teal = [13, 68, 74];
  const coral = [214, 79, 52];
  const gold = [199, 146, 36];
  const rgba = createCanvasBuffer(SIZE, sand);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  drawAsymmetricFrame(rgba, SIZE, teal, coral, 3003);

  // Astrolabe off-center rings & tick marks
  for (let i = 0; i < 42; i += 1) {
    const a = (i / 42) * Math.PI * 2;
    const rIn = 185 + (i % 3) * 14;
    const rOut = 232 + (i % 2) * 18;
    drawThickLine(
      rgba,
      SIZE,
      cx + Math.cos(a) * rIn,
      cy + Math.sin(a) * rIn,
      cx + Math.cos(a) * rOut,
      cy + Math.sin(a) * rOut,
      i % 4 === 0 ? 9 : 5,
      i % 3 === 0 ? coral : teal
    );
  }

  // Logarithmic Nautilus Spiral & Chambers
  const pts = [];
  for (let t = 0; t <= 48; t += 1) {
    const theta = t * 0.24;
    const radius = 14 * Math.exp(0.19 * theta);
    if (radius > 210) break;
    pts.push([cx + Math.cos(theta) * radius, cy + Math.sin(theta) * radius]);
  }
  for (let i = 1; i < pts.length; i += 1) {
    drawThickLine(rgba, SIZE, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 14, teal);
    if (i % 3 === 0) {
      drawThickLine(rgba, SIZE, cx, cy, pts[i][0], pts[i][1], 7, i % 6 === 0 ? coral : gold);
    }
  }

  // Distinct Coral Trident / Fin shards for high-contrast corners inside frame
  fillPolygon(rgba, SIZE, [[95, 340], [168, 290], [150, 395]], coral);
  fillPolygon(rgba, SIZE, [[665, 295], [592, 240], [612, 348]], gold);
  fillPolygon(rgba, SIZE, [[335, 650], [410, 588], [450, 662]], teal);

  return rgba;
};

const MARKERS = [
  {
    identifier: 'M001',
    name: 'Canopy Compass & Owl Crest',
    imageFile: 'M001_canopy_owl.png',
    targetFile: 'M001.mind',
    draw: generateMarkerM001,
  },
  {
    identifier: 'M002',
    name: 'Alpine Stag & Contour Crest',
    imageFile: 'M002_alpine_stag.png',
    targetFile: 'M002.mind',
    draw: generateMarkerM002,
  },
  {
    identifier: 'M003',
    name: 'Reef Nautilus & Tidal Astrolabe',
    imageFile: 'M003_reef_nautilus.png',
    targetFile: 'M003.mind',
    draw: generateMarkerM003,
  },
];

const compileAndSave = async (images, outputFilePath) => {
  const compiler = new NodeMindCompiler();
  await compiler.compileImageTargets(images, () => {});
  const buffer = Buffer.from(compiler.exportData());
  fs.writeFileSync(outputFilePath, buffer);
  const decoded = msgpack.decode(buffer);
  return {
    bytes: buffer.length,
    version: decoded.v,
    targetCount: decoded.dataList.length,
  };
};

const main = async () => {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
  fs.mkdirSync(TARGETS_DIR, { recursive: true });

  const compiledImages = [];
  const mappingEntries = [];

  for (let i = 0; i < MARKERS.length; i += 1) {
    const marker = MARKERS[i];
    const rgba = marker.draw();
    const pngBuffer = encodePng(SIZE, SIZE, rgba);
    const imagePath = path.join(IMAGES_DIR, marker.imageFile);
    fs.writeFileSync(imagePath, pngBuffer);

    const imageObj = { width: SIZE, height: SIZE, rgba };
    compiledImages.push(imageObj);

    const singleTargetPath = path.join(TARGETS_DIR, marker.targetFile);
    const singleInfo = await compileAndSave([imageObj], singleTargetPath);

    mappingEntries.push({
      targetIndex: i,
      identifier: marker.identifier,
      name: marker.name,
      imagePath: `/markers/images/${marker.imageFile}`,
      individualMindTargetPath: `/markers/targets/${marker.targetFile}`,
      individualTargetBytes: singleInfo.bytes,
      combinedMindTargetPath: '/markers/targets/test-markers.mind',
    });

    console.log(
      `[OK] ${marker.identifier}: PNG (${pngBuffer.length} bytes) & ${marker.targetFile} (${singleInfo.bytes} bytes, v${singleInfo.version}, targets=${singleInfo.targetCount})`
    );
  }

  const combinedPath = path.join(TARGETS_DIR, 'test-markers.mind');
  const combinedInfo = await compileAndSave(compiledImages, combinedPath);

  const mappingPayload = {
    mindArVersion: '1.2.5',
    formatVersion: combinedInfo.version,
    combinedTargetFile: '/markers/targets/test-markers.mind',
    combinedTargetBytes: combinedInfo.bytes,
    totalTargetsCompiled: combinedInfo.targetCount,
    targets: mappingEntries,
  };

  fs.writeFileSync(
    path.join(TARGETS_DIR, 'target-mapping.json'),
    `${JSON.stringify(mappingPayload, null, 2)}\n`,
    'utf8'
  );

  console.log(
    `[OK] Combined target test-markers.mind: ${combinedInfo.bytes} bytes, v${combinedInfo.version}, targets=${combinedInfo.targetCount}`
  );
};

main().catch((err) => {
  console.error('MindAR target generation failed:', err);
  process.exit(1);
});
