const cloudinary = require('cloudinary').v2;
const fs = require('node:fs/promises');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

function isConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

function createReference(resourceType, publicId, format) {
  const encodedId = Buffer.from(publicId, 'utf8').toString('base64url');
  return `cloudinary:v1:${resourceType}:${format}:${encodedId}`;
}

function parseReference(reference) {
  const match = /^cloudinary:v1:(image|raw):([a-z0-9]+):([A-Za-z0-9_-]+)$/.exec(reference || '');
  if (match) {
    return {
      resourceType: match[1],
      format: match[2],
      publicId: Buffer.from(match[3], 'base64url').toString('utf8'),
    };
  }
  if (typeof reference === 'string' && reference.startsWith('cloudinary:')) {
    return { resourceType: 'image', format: null, publicId: reference.slice('cloudinary:'.length) };
  }
  return null;
}

async function storeUpload(file, resourceType) {
  if (!file || !['image', 'raw'].includes(resourceType)) {
    throw new TypeError('A valid uploaded file and Cloudinary resource type are required.');
  }
  if (!isConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      const error = new Error('Cloudinary is required in production for driver photos and documents.');
      error.code = 'CLOUDINARY_NOT_CONFIGURED';
      throw error;
    }
    return file.filename;
  }

  const result = await cloudinary.uploader.upload(file.path, {
    folder: resourceType === 'image' ? 'mytruckmovers/truck-photos' : 'mytruckmovers/driver-documents',
    resource_type: resourceType,
    type: 'authenticated',
    use_filename: false,
    unique_filename: true,
  });
  try {
    await fs.unlink(file.path);
  } catch (error) {
    console.error('Temporary upload cleanup failed:', error.message);
  }
  return createReference(resourceType, result.public_id, result.format || 'pdf');
}

function downloadUrl(reference) {
  const asset = parseReference(reference);
  if (!asset || !isConfigured()) return null;
  if (asset.resourceType === 'raw') {
    return cloudinary.utils.private_download_url(asset.publicId, asset.format, {
      resource_type: 'raw',
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + 60,
      attachment: true,
    });
  }
  return cloudinary.url(asset.publicId, {
    resource_type: 'image',
    type: 'authenticated',
    secure: true,
    sign_url: true,
  });
}

async function deleteAsset(reference) {
  const asset = parseReference(reference);
  if (!asset || !isConfigured()) return;
  return cloudinary.uploader.destroy(asset.publicId, {
    resource_type: asset.resourceType,
    type: 'authenticated',
    invalidate: true,
  });
}

module.exports = { createReference, parseReference, isConfigured, storeUpload, downloadUrl, deleteAsset };
