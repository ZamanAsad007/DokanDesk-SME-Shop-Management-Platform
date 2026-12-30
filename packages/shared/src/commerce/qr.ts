/**
 * Deterministic, zero-dependency QR Code Matrix & SVG generator (Byte mode, EC Level M, Versions 1-10).
 * Supports URLs up to 213 UTF-8 bytes.
 */

interface QrVersionSpec {
  version: number;
  size: number;
  totalCodewords: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: ReadonlyArray<{ count: number; dataCodewords: number }>;
  alignmentCenters: readonly number[];
}

const QR_VERSIONS_M: readonly QrVersionSpec[] = [
  { version: 1, size: 21, totalCodewords: 26, dataCodewords: 16, ecPerBlock: 10, blocks: [{ count: 1, dataCodewords: 16 }], alignmentCenters: [] },
  { version: 2, size: 25, totalCodewords: 44, dataCodewords: 28, ecPerBlock: 16, blocks: [{ count: 1, dataCodewords: 28 }], alignmentCenters: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, dataCodewords: 44, ecPerBlock: 26, blocks: [{ count: 1, dataCodewords: 44 }], alignmentCenters: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, dataCodewords: 64, ecPerBlock: 18, blocks: [{ count: 2, dataCodewords: 32 }], alignmentCenters: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, dataCodewords: 86, ecPerBlock: 24, blocks: [{ count: 2, dataCodewords: 43 }], alignmentCenters: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, dataCodewords: 108, ecPerBlock: 16, blocks: [{ count: 4, dataCodewords: 27 }], alignmentCenters: [6, 34] },
  { version: 7, size: 45, totalCodewords: 196, dataCodewords: 124, ecPerBlock: 18, blocks: [{ count: 4, dataCodewords: 31 }], alignmentCenters: [6, 22, 38] },
  { version: 8, size: 49, totalCodewords: 242, dataCodewords: 154, ecPerBlock: 22, blocks: [{ count: 2, dataCodewords: 38 }, { count: 2, dataCodewords: 39 }], alignmentCenters: [6, 24, 42] },
  { version: 9, size: 53, totalCodewords: 292, dataCodewords: 182, ecPerBlock: 22, blocks: [{ count: 3, dataCodewords: 36 }, { count: 2, dataCodewords: 37 }], alignmentCenters: [6, 26, 46] },
  { version: 10, size: 57, totalCodewords: 346, dataCodewords: 216, ecPerBlock: 26, blocks: [{ count: 4, dataCodewords: 43 }, { count: 1, dataCodewords: 44 }], alignmentCenters: [6, 28, 50] },
];

// GF(256) exp/log tables with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function encodeBytesToUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function selectVersion(byteLength: number): QrVersionSpec {
  for (const spec of QR_VERSIONS_M) {
    const charCountBits = spec.version <= 9 ? 8 : 16;
    const overheadBits = 4 + charCountBits;
    const maxBytes = Math.floor((spec.dataCodewords * 8 - overheadBits) / 8);
    if (byteLength <= maxBytes) {
      return spec;
    }
  }
  throw new Error('QR payload exceeds supported length (max 213 bytes)');
}

function buildCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxDataBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxDataBits - bits.length);
  pushBits(0, terminatorLen);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxDataBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const dataBytes = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < spec.dataCodewords; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) {
      v = (v << 1) | bits[i * 8 + b];
    }
    dataBytes[i] = v;
  }

  // Split into blocks and compute EC
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const group of spec.blocks) {
    for (let c = 0; c < group.count; c++) {
      const block = dataBytes.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
    }
  }

  // Interleave data codewords, then EC codewords
  const result = new Uint8Array(spec.totalCodewords);
  let outIdx = 0;
  const maxDataBlockLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataBlockLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        result[outIdx++] = block[i];
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      result[outIdx++] = ec[i];
    }
  }

  return result;
}

function drawFinderPattern(
  modules: (boolean | null)[][],
  isFunction: boolean[][],
  row: number,
  col: number,
) {
  const size = modules.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      const dark =
        r >= 0 &&
        r <= 6 &&
        c >= 0 &&
        c <= 6 &&
        (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      modules[rr][cc] = dark;
      isFunction[rr][cc] = true;
    }
  }
}

function drawAlignmentPattern(
  modules: (boolean | null)[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
) {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      modules[centerRow + r][centerCol + c] = dark;
      isFunction[centerRow + r][centerCol + c] = true;
    }
  }
}

function computeFormatBits(maskPattern: number): number {
  // EC Level M = 00
  const data = (0b00 << 3) | maskPattern;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) {
      rem ^= 0b10100110111 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function applyMaskAndFormat(
  baseModules: boolean[][],
  isFunction: boolean[][],
  maskPattern: number,
): boolean[][] {
  const size = baseModules.length;
  const grid = baseModules.map((row) => [...row]);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFunction[r][c]) continue;
      let invert = false;
      switch (maskPattern) {
        case 0:
          invert = (r + c) % 2 === 0;
          break;
        case 1:
          invert = r % 2 === 0;
          break;
        case 2:
          invert = c % 3 === 0;
          break;
        case 3:
          invert = (r + c) % 3 === 0;
          break;
        case 4:
          invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
          break;
        case 5:
          invert = ((r * c) % 2) + ((r * c) % 3) === 0;
          break;
        case 6:
          invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
          break;
        case 7:
          invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
          break;
      }
      if (invert) grid[r][c] = !grid[r][c];
    }
  }

  const formatBits = computeFormatBits(maskPattern);
  for (let i = 0; i <= 5; i++) {
    const bit = Boolean((formatBits >> i) & 1);
    grid[8][i] = bit;
    grid[size - 1 - i][8] = bit;
  }
  grid[8][7] = Boolean((formatBits >> 6) & 1);
  grid[size - 7][8] = Boolean((formatBits >> 6) & 1);
  grid[8][8] = Boolean((formatBits >> 7) & 1);
  grid[8][size - 8] = Boolean((formatBits >> 7) & 1);
  grid[7][8] = Boolean((formatBits >> 8) & 1);
  grid[8][size - 7] = Boolean((formatBits >> 8) & 1);
  for (let i = 9; i < 15; i++) {
    const bit = Boolean((formatBits >> i) & 1);
    grid[14 - i][8] = bit;
    grid[8][size - 15 + i] = bit;
  }

  return grid;
}

function penaltyScore(grid: boolean[][]): number {
  const size = grid.length;
  let score = 0;

  // Adjacent same-color runs in rows & cols
  for (let r = 0; r < size; r++) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = grid[r][c];
      if (
        grid[r][c + 1] === color &&
        grid[r + 1][c] === color &&
        grid[r + 1][c + 1] === color
      ) {
        score += 3;
      }
    }
  }

  return score;
}

/**
 * Generates a boolean QR matrix (true = dark module) for the provided string.
 */
export function generateQrMatrix(text: string): boolean[][] {
  const bytes = encodeBytesToUtf8(text);
  const spec = selectVersion(bytes.length);
  const codewords = buildCodewords(bytes, spec);
  const size = spec.size;

  const modules: (boolean | null)[][] = Array.from({ length: size }, () =>
    Array<boolean | null>(size).fill(null),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  // Finder patterns
  drawFinderPattern(modules, isFunction, 0, 0);
  drawFinderPattern(modules, isFunction, 0, size - 7);
  drawFinderPattern(modules, isFunction, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    modules[6][i] = dark;
    isFunction[6][i] = true;
    modules[i][6] = dark;
    isFunction[i][6] = true;
  }

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (const r of centers) {
    for (const c of centers) {
      if (
        (r === 6 && c === 6) ||
        (r === 6 && c === size - 7) ||
        (r === size - 7 && c === 6)
      ) {
        continue;
      }
      drawAlignmentPattern(modules, isFunction, r, c);
    }
  }

  // Dark module & reserve format info areas
  modules[size - 8][8] = true;
  isFunction[size - 8][8] = true;
  for (let i = 0; i <= 8; i++) {
    if (!isFunction[8][i]) isFunction[8][i] = true;
    if (!isFunction[i][8]) isFunction[i][8] = true;
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunction[8][i]) isFunction[8][i] = true;
    if (!isFunction[i][8]) isFunction[i][8] = true;
  }

  // Place data bits in zig-zag order
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunction[r][c]) {
          let dark = false;
          if (bitIdx < totalBits) {
            const byte = codewords[bitIdx >> 3];
            dark = Boolean((byte >> (7 - (bitIdx & 7))) & 1);
            bitIdx++;
          }
          modules[r][c] = dark;
        }
      }
    }
    upward = !upward;
  }

  const baseModules = modules.map((row) => row.map((v) => Boolean(v)));

  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMaskAndFormat(baseModules, isFunction, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return bestGrid;
}

/**
 * Renders a self-contained SVG string for a QR code.
 */
export function generateQrSvg(
  text: string,
  options: { size?: number; margin?: number } = {},
): string {
  const matrix = generateQrMatrix(text);
  const margin = options.margin ?? 4;
  const viewSize = matrix.length + margin * 2;
  const pixelSize = options.size ?? 200;

  const rects: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r][c]) {
        rects.push(`<rect x="${c + margin}" y="${r + margin}" width="1" height="1"/>`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><g fill="#000000">${rects.join('')}</g></svg>`;
}
