<h1 align="center">Spine</h1>
<p align="center">A virtual bookshelf for English and Bengali books.</p>
<p align="center"><code>Node.js 24</code> · <code>SQLite</code> · <code>Cloudflare Workers</code> · <code>D1</code></p>

I built Spine to browse my collection the way I browse a physical shelf. Search in English or Bangla, add a spine photo and export a short video of your shelf.

## Run locally

```sh
npm start
```

Open [your shelf](http://127.0.0.1:8765/). Books are stored locally in `data/spine.sqlite`. No separate database setup is needed.

Run `npm run check` and `npm test` to verify changes.

[Deployment](docs/DEPLOYMENT.md) · [API](docs/API.md) · [Artwork credits](docs/ASSET_CREDITS.md)
