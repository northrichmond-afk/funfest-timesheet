// The home page sends people who are signed in on this browser, or who came with a sign-in link, straight to the app (one
// link for everyone). Anyone else sees the page first: Google's check of the app needs a home page that says what it
// does and links the privacy policy, without signing in.
(() => {
  let signedIn = false;
  try { signedIn = Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)); } catch { /* storage switched off: the page shows */ }
  if (signedIn || location.search || location.hash) location.replace('app/' + location.search + location.hash);
})();
