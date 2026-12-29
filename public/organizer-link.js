const form = document.querySelector('#magic-form');
const token = window.location.hash.slice(1);
window.history.replaceState(null, '', window.location.pathname);
form.elements.token.value = token;
form.submit();
