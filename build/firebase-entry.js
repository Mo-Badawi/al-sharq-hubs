// Entry for the bundled Firebase SDK (built into public/vendor/firebase.js by `npm run build:firebase`).
export { initializeApp } from 'firebase/app';
export {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, sendEmailVerification, updatePassword, reauthenticateWithCredential,
  EmailAuthProvider, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, reauthenticateWithPopup, signInWithCredential, deleteUser, updateProfile, connectAuthEmulator, browserLocalPersistence, setPersistence,
} from 'firebase/auth';
export {
  initializeFirestore, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection, collectionGroup,
  query, where, orderBy, limit, writeBatch, runTransaction, increment, getCountFromServer, connectFirestoreEmulator,
  documentId, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache, onSnapshot,
} from 'firebase/firestore';
