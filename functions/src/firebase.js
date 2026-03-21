let dbInstance;
let adminLib;
let firestoreLib;
let storageBucketInstance;

function getAdminLib() {
  if (!adminLib) {
    adminLib = require("firebase-admin");
  }

  return adminLib;
}

function getFirestoreLib() {
  if (!firestoreLib) {
    firestoreLib = require("firebase-admin/firestore");
  }

  return firestoreLib;
}

function getAdminApp() {
  const admin = getAdminLib();

  if (!admin.apps.length) {
    admin.initializeApp();
  }

  return admin.app();
}

function getDb() {
  if (!dbInstance) {
    const {getFirestore} = getFirestoreLib();
    dbInstance = getFirestore(getAdminApp());
  }

  return dbInstance;
}

function getConfiguredStorageBucketName() {
  const explicitBucket =
    typeof process.env.SUFALY_STORAGE_BUCKET === "string" ?
      process.env.SUFALY_STORAGE_BUCKET.trim() :
      "";

  if (explicitBucket) {
    return explicitBucket;
  }

  const app = getAdminApp();

  if (typeof app.options.storageBucket === "string" && app.options.storageBucket.trim()) {
    return app.options.storageBucket.trim();
  }

  if (typeof process.env.FIREBASE_CONFIG === "string" && process.env.FIREBASE_CONFIG.trim()) {
    try {
      const firebaseConfig = JSON.parse(process.env.FIREBASE_CONFIG);
      const bucketName =
        typeof firebaseConfig.storageBucket === "string" ?
          firebaseConfig.storageBucket.trim() :
          "";

      if (bucketName) {
        return bucketName;
      }
    } catch (error) {
      // Ignore invalid FIREBASE_CONFIG payloads and fall through to the explicit error.
    }
  }

  throw new Error(
    "Cloud Storage bucket is not configured. Enable Firebase Storage or set SUFALY_STORAGE_BUCKET."
  );
}

function getStorageBucket() {
  if (!storageBucketInstance) {
    const admin = getAdminLib();
    storageBucketInstance = admin.storage().bucket(getConfiguredStorageBucketName());
  }

  return storageBucketInstance;
}

module.exports = {
  getAdminLib,
  getAdminApp,
  getDb,
  getFirestoreLib,
  getConfiguredStorageBucketName,
  getStorageBucket
};
