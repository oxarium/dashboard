// Runs before first paint. Reads only non-sensitive preferences kept in localStorage: the theme,
// the language and a hidden sidebar.
(function () {
	var root = document.documentElement;
	try {
		if (localStorage.getItem('sidebar') === 'closed') root.dataset.sidebar = 'closed';
		var theme = localStorage.getItem('theme');
		var dark =
			theme === 'dark' ||
			(theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
		root.classList.toggle('dark', dark);
		var locale = localStorage.getItem('locale');
		if (locale === 'en' || locale === 'id') root.lang = locale;
	} catch (_) {
		/* storage unavailable: keep defaults */
	}
})();
