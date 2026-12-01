const test = require('node:test');
const assert = require('node:assert/strict');

process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_API_SECRET = 'test-secret';

const storage = require('./file-storage');

test('Cloudinary references preserve resource type and nested public IDs', () => {
  const reference = storage.createReference('raw', 'mytruckmovers/driver-documents/id-123.pdf', 'pdf');
  assert.deepEqual(storage.parseReference(reference), {
    resourceType: 'raw',
    format: 'pdf',
    publicId: 'mytruckmovers/driver-documents/id-123.pdf',
  });
});

test('authenticated PDF references produce short-lived private download URLs', () => {
  const reference = storage.createReference('raw', 'mytruckmovers/driver-documents/id-123.pdf', 'pdf');
  const url = new URL(storage.downloadUrl(reference));
  assert.equal(url.protocol, 'https:');
  assert.match(url.pathname, /\/raw\/download$/);
  assert.equal(url.searchParams.get('expires_at') !== null, true);
  assert.equal(url.searchParams.get('attachment'), 'true');
});

test('legacy Cloudinary photo references remain readable', () => {
  assert.deepEqual(storage.parseReference('cloudinary:mytruckmovers/truck-photos/truck-123'), {
    resourceType: 'image',
    format: null,
    publicId: 'mytruckmovers/truck-photos/truck-123',
  });
});

test('production uploads fail explicitly when Cloudinary credentials are missing', async () => {
  const saved = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
    nodeEnv: process.env.NODE_ENV,
  };
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  process.env.NODE_ENV = 'production';
  try {
    await assert.rejects(
      storage.storeUpload({ filename: 'id.pdf' }, 'raw'),
      (error) => error.code === 'CLOUDINARY_NOT_CONFIGURED',
    );
  } finally {
    if (saved.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = saved.cloudName;
    if (saved.apiKey === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = saved.apiKey;
    if (saved.apiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = saved.apiSecret;
    if (saved.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved.nodeEnv;
  }
});
