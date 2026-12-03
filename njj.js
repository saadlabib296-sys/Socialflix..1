// Paste your Firebase Web App config below after creating a Firebase project.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, updateProfile
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore, collection, addDoc, query, orderBy, onSnapshot,
  serverTimestamp, doc, getDoc, runTransaction, limit
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  getStorage, ref, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyA7onhadaYnsBsUpDrtTO42YnyYcKDLCB8",
  authDomain: "social333-d4825.firebaseapp.com",
  projectId: "social333-d4825",
  storageBucket: "social333-d4825.firebasestorage.app",
  messagingSenderId: "68617289096",
  appId: "1:68617289096:web:44d5400794b89166330e3d"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const $ = (id) => document.getElementById(id);

let mode = "login";
let stopFeed = null;
let currentUser = null;
let selectedImage = null;
const commentListeners = new Map();

function show(id, visible) { $(id).classList.toggle("hidden", !visible); }
function message(id, text) { $(id).textContent = text; }
function setMode(next) {
  mode = next;
  $("login-tab").classList.toggle("active", mode === "login");
  $("signup-tab").classList.toggle("active", mode === "signup");
  show("name-wrap", mode === "signup");
  $("auth-submit").textContent = mode === "login" ? "Log in" : "Create account";
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  message("auth-message", "");
}
$("login-tab").addEventListener("click", () => setMode("login"));
$("signup-tab").addEventListener("click", () => setMode("signup"));

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  message("auth-message", "");
  $("auth-submit").disabled = true;
  try {
    const email = $("email").value.trim();
    const password = $("password").value;
    if (mode === "signup") {
      const name = $("display-name").value.trim();
      if (!name) throw new Error("Please enter your name.");
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: name });
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    message("auth-message", friendlyError(error));
  } finally {
    $("auth-submit").disabled = false;
  }
});

function friendlyError(error) {
  const messages = {
    "auth/email-already-in-use": "This email already has an account. Please log in.",
    "auth/invalid-email": "Please check the email address.",
    "auth/weak-password": "Use a password with at least 6 characters.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/network-request-failed": "Internet connection problem. Try again."
  };
  return messages[error.code] || error.message || "Something went wrong.";
}

async function isApproved(user) {
  const member = await getDoc(doc(db, "members", user.uid));
  return member.exists() && member.data().approved === true;
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  stopAllListeners();
  show("auth-panel", false); show("app-panel", false); show("blocked-panel", false);
  show("logout-btn", !!user);
  if (!user) {
    show("auth-panel", true);
    $("user-label").textContent = "";
    return;
  }
  $("user-label").textContent = user.displayName || user.email;
  try {
    if (!(await isApproved(user))) { show("blocked-panel", true); return; }
    show("app-panel", true);
    startFeed();
  } catch (error) {
    show("blocked-panel", true);
    console.error(error);
  }
});

function stopAllListeners() {
  if (stopFeed) { stopFeed(); stopFeed = null; }
  for (const stop of commentListeners.values()) stop();
  commentListeners.clear();
}

function startFeed() {
  const postsQuery = query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(40));
  stopFeed = onSnapshot(postsQuery, (snapshot) => {
    const feed = $("feed");
    feed.replaceChildren();
    if (snapshot.empty) {
      const empty = document.createElement("p");
      empty.className = "empty"; empty.textContent = "No posts yet. Share the first update!";
      feed.append(empty); return;
    }
    snapshot.forEach((postSnapshot) => renderPost(postSnapshot.id, postSnapshot.data(), feed));
  }, (error) => {
    $("feed").textContent = "Could not load posts. Check Firebase rules and setup.";
    console.error(error);
  });
}

function renderPost(postId, post, feed) {
  const card = document.createElement("article"); card.className = "post";
  const top = document.createElement("div"); top.className = "post-top";
  const name = document.createElement("span"); name.className = "post-name";
  name.textContent = post.authorName || "Friend";
  const date = document.createElement("span"); date.className = "post-date";
  date.textContent = post.createdAt?.toDate ? post.createdAt.toDate().toLocaleString() : "Just now";
  top.append(name, date); card.append(top);

  if (post.text) {
    const body = document.createElement("p"); body.className = "post-body";
    body.textContent = post.text; card.append(body);
  }
  if (post.imageUrl) {
    const image = document.createElement("img"); image.className = "post-image";
    image.src = post.imageUrl; image.alt = "Photo shared by " + (post.authorName || "a friend");
    image.loading = "lazy"; card.append(image);
  }

  const actions = document.createElement("div"); actions.className = "post-actions";
  const like = document.createElement("button"); like.className = "like-btn"; like.textContent = "♡ Like";
  like.addEventListener("click", () => toggleLike(postId, like));
  actions.append(like); card.append(actions);

  const comments = document.createElement("section"); comments.className = "comments";
  const heading = document.createElement("h3"); heading.textContent = "Comments";
  const list = document.createElement("div"); list.id = "comments-" + postId;
  const form = document.createElement("form"); form.className = "comment-form";
  const input = document.createElement("input"); input.maxLength = 300;
  input.placeholder = "Write a comment…"; input.setAttribute("aria-label", "Write a comment");
  input.required = true;
  const send = document.createElement("button"); send.className = "primary"; send.textContent = "Send";
  form.append(input, send);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim(); if (!text || !currentUser) return;
    send.disabled = true;
    try {
      await addDoc(collection(db, "posts", postId, "comments"), {
        text, authorUid: currentUser.uid,
        authorName: currentUser.displayName || "Friend",
        createdAt: serverTimestamp()
      });
      input.value = "";
    } catch (error) { alert("Comment failed. Check your connection and Firebase rules."); }
    finally { send.disabled = false; }
  });
  comments.append(heading, list, form); card.append(comments); feed.append(card);
  watchComments(postId, list);
}

function watchComments(postId, list) {
  const commentsQuery = query(collection(db, "posts", postId, "comments"), orderBy("createdAt", "asc"), limit(50));
  const stop = onSnapshot(commentsQuery, (snapshot) => {
    list.replaceChildren();
    snapshot.forEach((commentDoc) => {
      const data = commentDoc.data();
      const row = document.createElement("div"); row.className = "comment";
      const author = document.createElement("strong"); author.textContent = data.authorName || "Friend";
      const content = document.createElement("span"); content.textContent = data.text || "";
      row.append(author, content); list.append(row);
    });
  }, (error) => { list.textContent = "Could not load comments."; console.error(error); });
  commentListeners.set(postId, stop);
}

async function toggleLike(postId, button) {
  if (!currentUser) return;
  const likeRef = doc(db, "posts", postId, "likes", currentUser.uid);
  try {
    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(likeRef);
      if (existing.exists()) transaction.delete(likeRef);
      else transaction.set(likeRef, { uid: currentUser.uid, createdAt: serverTimestamp() });
    });
    button.classList.toggle("liked");
    button.textContent = button.classList.contains("liked") ? "♥ Liked" : "♡ Like";
  } catch (error) { console.error(error); }
}

$("post-image").addEventListener("change", () => {
  const file = $("post-image").files[0];
  selectedImage = file || null;
  if (!file) { show("image-preview-wrap", false); return; }
  const allowed = ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) {
    alert("Choose a JPG, PNG or WebP photo up to 5 MB.");
    $("post-image").value = ""; selectedImage = null;
    show("image-preview-wrap", false); return;
  }
  $("image-preview").src = URL.createObjectURL(file);
  show("image-preview-wrap", true);
});
$("clear-image").addEventListener("click", () => {
  $("post-image").value = ""; selectedImage = null;
  $("image-preview").removeAttribute("src"); show("image-preview-wrap", false);
});

$("post-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser) return;
  const text = $("post-text").value.trim();
  if (!text && !selectedImage) { message("post-message", "Write something or choose a photo."); return; }
  const button = $("post-submit"); button.disabled = true;
  let uploadedPath = null;
  try {
    let imageUrl = null;
    if (selectedImage) {
      message("upload-status", "Uploading photo…");
      const safeName = selectedImage.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
      uploadedPath = `post-images/${currentUser.uid}/${crypto.randomUUID()}-${safeName}`;
      const imageRef = ref(storage, uploadedPath);
      await uploadBytes(imageRef, selectedImage, { contentType: selectedImage.type });
      imageUrl = await getDownloadURL(imageRef);
    }
    await addDoc(collection(db, "posts"), {
      text, imageUrl, imagePath: uploadedPath,
      authorUid: currentUser.uid,
      authorName: currentUser.displayName || "Friend",
      createdAt: serverTimestamp()
    });
    $("post-text").value = ""; $("post-image").value = ""; selectedImage = null;
    show("image-preview-wrap", false);
    message("post-message", "Your post was shared!");
    message("upload-status", "");
  } catch (error) {
    if (uploadedPath) {
      try { await deleteObject(ref(storage, uploadedPath)); } catch (_) {}
    }
    message("post-message", "Could not share. Check Firebase Storage setup/rules and your connection.");
    console.error(error);
  } finally { button.disabled = false; }
});

async function logout() { await signOut(auth); }
$("logout-btn").addEventListener("click", logout);
$("blocked-logout").addEventListener("click", logout);
