const axios = require('axios');

(async () => {
	try {
		const api = axios.create({ baseURL: 'http://qbittorrent:8080/api/v2' });
		const login = await api.post('/auth/login', 'username=admin&password=adminadmin', {
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
		});
		api.defaults.headers.Cookie = login.headers['set-cookie'][0];

		const torrents = await api.get('/torrents/info');
		console.log('\n=== TORRENTS ===');
		torrents.data.forEach(t => {
			console.log(`\nHash: ${t.hash}`);
			console.log(`Name: ${t.name}`);
			console.log(`State: ${t.state}`);
			console.log(`Progress: ${(t.progress * 100).toFixed(2)}%`);
			console.log(`Downloaded: ${(t.downloaded / 1024 / 1024).toFixed(2)} MB`);
			console.log(`Size: ${(t.size / 1024 / 1024).toFixed(2)} MB`);
			console.log(`DL Speed: ${(t.dlspeed / 1024).toFixed(2)} KB/s`);
			console.log(`Peers: ${t.num_leechs} / Seeds: ${t.num_seeds}`);
			console.log(`Sequential: ${t.seq_dl}`);
		});
	} catch (err) {
		console.error('Error:', err.message);
	}
})();
