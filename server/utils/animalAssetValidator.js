const fs = require('fs');
const path = require('path');

const CLIENT_PUBLIC_DIR = path.resolve(__dirname, '../../client/public');
const MANIFEST_PATH = path.join(CLIENT_PUBLIC_DIR, 'models', 'animals', 'manifest.json');

const loadAnimalManifest = () => {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return null;
  }
};

const isValidGlbFile = (publicRelativePath) => {
  if (!publicRelativePath || typeof publicRelativePath !== 'string') {
    return false;
  }
  const normalized = publicRelativePath.replace(/^\/+/, '');
  const resolved = path.resolve(CLIENT_PUBLIC_DIR, normalized);
  if (!resolved.startsWith(CLIENT_PUBLIC_DIR)) {
    return false;
  }
  try {
    if (!fs.existsSync(resolved)) {
      return false;
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile() || stat.size < 12) {
      return false;
    }
    const fd = fs.openSync(resolved, 'r');
    try {
      const header = Buffer.alloc(8);
      const bytesRead = fs.readSync(fd, header, 0, 8, 0);
      if (bytesRead < 8) return false;
      return header.subarray(0, 4).toString('ascii') === 'glTF' && header.readUInt32LE(4) === 2;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
};

/**
 * Verify that an Animal record has an available, valid glTF 2.0 binary asset on disk.
 */
const verifyAnimalAsset = (animal) => {
  if (!animal || animal.status !== 'AVAILABLE') {
    return { valid: false, reason: 'Animal is unavailable' };
  }

  const manifest = loadAnimalManifest();
  const code = animal.code ? String(animal.code).toUpperCase() : null;

  if (code && manifest?.animals && Object.prototype.hasOwnProperty.call(manifest.animals, code)) {
    const entry = manifest.animals[code];
    if (!entry || entry.status !== 'AVAILABLE' || !entry.modelPath) {
      return {
        valid: false,
        reason: `Animal "${animal.name || code}" cannot be assigned because its 3D model asset is missing or unverified`,
      };
    }
    if (!isValidGlbFile(entry.modelPath)) {
      return {
        valid: false,
        reason: `Animal "${animal.name || code}" cannot be assigned because its GLB asset is missing or invalid`,
      };
    }
    return { valid: true, modelPath: entry.modelPath };
  }

  if (isValidGlbFile(animal.modelAssetPath)) {
    return { valid: true, modelPath: animal.modelAssetPath };
  }

  return {
    valid: false,
    reason: `Animal "${animal.name || code || 'unknown'}" cannot be assigned because its 3D model asset is missing or unverified`,
  };
};

const isAnimalAssetVerified = (animal) => verifyAnimalAsset(animal).valid;

module.exports = {
  verifyAnimalAsset,
  isAnimalAssetVerified,
};
