let dbInstance;
let adminLib;
let firestoreLib;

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

module.exports = {
  getAdminLib,
  getAdminApp,
  getDb,
  getFirestoreLib
};
