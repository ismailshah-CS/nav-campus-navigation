(function () {
  const form = document.getElementById('admin-login-form');
  const emailEl = document.getElementById('login-email');
  const passEl = document.getElementById('login-password');
  const errEl = document.getElementById('login-error');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.classList.remove('visible');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailEl.value.trim(), password: passEl.value }),
      });
      const data = await res.json();
      if (!res.ok) {
        errEl.textContent = data.error || 'Sign-in failed.';
        errEl.classList.add('visible');
        return;
      }
      window.location.href = '/admin';
    } catch {
      errEl.textContent = 'Connection error while signing in.';
      errEl.classList.add('visible');
    }
  });
})();
