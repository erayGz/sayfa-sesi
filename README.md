# Sayfa Sesi

[Türkçe](README.tr.md) · English

Sayfa Sesi is a local PDF reader that connects music to specific pages in novels, manga, and technical books. Use the scene analysis to review a passage, see where a soundtrack might begin, and build a playlist you can listen to while reading.

## What you can do

- Keep a private PDF library with per-book reading progress, page notes, keyboard navigation, and light, warm, and dark reading themes.
- Analyze up to eight pages at a time. Scene cards show an atmosphere, a suggested music start page, and a source excerpt that links back to the reader.
- Preview three catalog suggestions per scene for up to eight seconds and add a track to a playlist draft. Recognized music references in the text take priority on the page where they appear.
- Build and edit page-linked playlists. Catalog tracks play in the reader, and YouTube links open in the embedded player at an optional timestamp.
- Share playlists with other accounts on the same Sayfa Sesi instance that have uploaded the exact same PDF and selected the same book type. Uploaded PDFs stay private to their owners.

## Run locally

**Required** — .NET 10 SDK. **Optional** — Ollama for local AI analysis. The demo on the home screen works before you create an account.

```bash
git clone https://github.com/erayGz/sayfa-sesi.git
cd sayfa-sesi
dotnet run --urls http://localhost:5000
```

Open [localhost:5000](http://localhost:5000), select **Kitaplığım**, create a local account, and upload a PDF. Open **Atmosfer ve bölüm özeti**, choose a page range, and select **Bölümü analiz et**. Preview a track and use **Taslağa ekle** to add it to your draft.

To enable local AI analysis, start Ollama and install the default model:

```bash
ollama pull qwen2.5:1.5b
```

Set `Books__Model` to use another installed model. `Books__GpuLayers` and `Books__AnalysisTimeoutSeconds` control GPU offloading and the analysis timeout.

## How it works

| Component | Role |
| --- | --- |
| ASP.NET Core and C# | Serve the reader and handle accounts, PDFs, playlists, and scene analysis. |
| SQLite | Stores local accounts, books, reading progress, notes, playlists, and analysis results. A fresh instance creates `App_Data/sayfa-sesi.db`. |
| PDF.js and PdfPig | Render PDF pages in the browser and extract the text layer on the server. |
| Ollama and catalog ranking | Analyze text locally and rank tracks by scene mood, energy, listening history, and preferences. |

This is a local prototype with a Turkish interface. Scanned PDFs require OCR before they can be analyzed. If Ollama is unavailable or a scene reference cannot be resolved, the reader uses rule-based analysis and excerpts from the PDF. Model interpretations can contain errors, so each scene's source page is available for checking. Catalog audio and YouTube playback require internet access. Music credits and licenses are shown in the reader. Bundled PDF.js notices are in [wwwroot/pdfjs](wwwroot/pdfjs).
