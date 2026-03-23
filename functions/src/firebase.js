let dbInstance;
let adminLib;
let firestoreLib;
let storageBucketPromise;

function normalizeBucketName(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().replace(/^gs:\/\//i, "").replace(/\/+$/g, "");
}

function parseFirebaseConfig() {
  if (typeof process.env.FIREBASE_CONFIG !== "string" || !process.env.FIREBASE_CONFIG.trim()) {
    return null;
  }

  try {
    return JSON.parse(process.env.FIREBASE_CONFIG);
  } catch (error) {
    return null;
  }
}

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

function getConfiguredProjectId() {
  const app = getAdminApp();
  const firebaseConfig = parseFirebaseConfig();
  const candidates = [
    typeof process.env.GCLOUD_PROJECT === "string" ? process.env.GCLOUD_PROJECT : "",
    typeof process.env.GCP_PROJECT === "string" ? process.env.GCP_PROJECT : "",
    typeof app.options.projectId === "string" ? app.options.projectId : "",
    firebaseConfig && typeof firebaseConfig.projectId === "string" ? firebaseConfig.projectId : ""
  ];

  return candidates.map((value) => value.trim()).find(Boolean) || "";
}

function getExplicitStorageBucketName() {
  const firebaseConfig = parseFirebaseConfig();
  const explicitBucket =
    typeof process.env.SUFALY_STORAGE_BUCKET === "string" ?
      process.env.SUFALY_STORAGE_BUCKET :
      "";
  const normalizedExplicitBucket = normalizeBucketName(explicitBucket);

  if (normalizedExplicitBucket) {
    return normalizedExplicitBucket;
  }

  const app = getAdminApp();
  const appBucket = normalizeBucketName(
    typeof app.options.storageBucket === "string" ? app.options.storageBucket : ""
  );

  if (appBucket) {
    return appBucket;
  }

  const configBucket = normalizeBucketName(
    firebaseConfig && typeof firebaseConfig.storageBucket === "string" ?
      firebaseConfig.storageBucket :
      ""
  );

  if (configBucket) {
    return configBucket;
  }

  return "";
}

function getConfiguredStorageBucketName() {
  const explicitBucketName = getExplicitStorageBucketName();

  if (explicitBucketName) {
    return explicitBucketName;
  }

  const projectId = getConfiguredProjectId();

  if (projectId) {
    return projectId + ".firebasestorage.app";
  }

  throw new Error(
    "Cloud Storage bucket is not configured. Enable Firebase Storage or set SUFALY_STORAGE_BUCKET."
  );
}

function getDerivedBucketNames() {
  const projectId = getConfiguredProjectId();

  if (!projectId) {
    return [];
  }

  return [
    projectId + ".firebasestorage.app",
    projectId + ".appspot.com"
  ];
}

async function resolveDerivedStorageBucket(storage) {
  let lastError;

  for (const bucketName of getDerivedBucketNames()) {
    const bucket = storage.bucket(bucketName);

    try {
      const [exists] = await bucket.exists();

      if (exists) {
        return bucket;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    throw lastError;
  }

  throw new Error(
    "Cloud Storage bucket is not configured. Enable Firebase Storage or set SUFALY_STORAGE_BUCKET."
  );
}

function getStorageBucket() {
  if (!storageBucketPromise) {
    const admin = getAdminLib();
    const storage = admin.storage();
    const explicitBucketName = getExplicitStorageBucketName();

    storageBucketPromise = explicitBucketName ?
      Promise.resolve(storage.bucket(explicitBucketName)) :
      resolveDerivedStorageBucket(storage);
  }

  return storageBucketPromise;
}

module.exports = {
  getAdminLib,
  getAdminApp,
  getDb,
  getFirestoreLib,
  getConfiguredStorageBucketName,
  getStorageBucket
};
