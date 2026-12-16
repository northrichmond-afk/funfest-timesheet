// The home page sends people straight to the app (one link for everyone); the page itself stays for anyone without
// JavaScript and for Google's checks (it names the app and links the privacy policy and terms).
location.replace('app/' + location.search + location.hash);
