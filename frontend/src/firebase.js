// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "doraai-7865f.firebaseapp.com",
  projectId: "doraai-7865f",
  storageBucket: "doraai-7865f.firebasestorage.app",
  messagingSenderId: "1045636251848",
  appId: "1:1045636251848:web:fe978f5b8fc4f1e282e5fd"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app)
const provider = new GoogleAuthProvider()
provider.setCustomParameters({ prompt: 'select_account' })

export {auth, provider}