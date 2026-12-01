# Sayfa Sesi

English · [Türkçe](README.tr.md)

Sayfa Sesi is a local PDF reader that pairs pages with music and lets readers ask questions that link back to the book. I wanted the soundtrack to start when I reached a particular scene in a manga. I built that idea into a reader for manga, novels, and technical books, with a personal library and an optional reading room.

## Main flow

1. **Open a book.** Try the manga or novel sample from the home screen, or sign in through **My Library** and upload a PDF. Choose the book type so the analysis can use the appropriate context.
2. **Read and come back later.** Turn pages with **Previous** and **Next** or jump to a page number. Adjacent pages turn with a book-like animation that respects reduced-motion settings. Add private notes, change the paper theme, or switch to full screen. **Continue reading** takes you back to the last book and saved page.
3. **Find a soundtrack for a chapter.** Under **Mood and chapter summary**, select up to eight pages and optionally enter a mood. **Quick analysis** shows excerpts, scene ranges, and ranked tracks. **Expand with AI** shows the quick result first and adds local model details when they are available. Each scene links back to a source page and suggests where the music should start.
4. **Build your playlist.** Preview the suggested tracks, use **Add to draft**, and save the list. You can also add catalog tracks or YouTube links manually, set a video's starting time, and upload a cover image. Select the list and start playback in the reader to hear its tracks on their assigned pages.
5. **Ask about the book.** Use **Ask My Book** to pick a page range and enter a question. The local model returns a short answer, an explanation, and a clickable source. For questions that the selected excerpts cannot support, the app explains what information is missing.

### Community and reading rooms

- **Community playlists** are available to signed-in readers on the same instance who have uploaded an identical PDF and selected the same book type. A shared playlist includes its cover. Uploaded books and private notes stay in each reader's own library.
- In **Reading room → Start room**, the host can copy an invitation for readers who have the same PDF. Guests can follow the host's page or pause and read at their own pace. The room shares the page and the online reader count. It holds up to eight accounts and expires after six hours or a server restart.

## Technology and architecture

| Technology | What it does in Sayfa Sesi |
| --- | --- |
| C# and ASP.NET Core on .NET 10 | Serve the reader and the API. Handle cookie-based sign-in, PDF uploads, playlists, analysis, and reading room authorization. |
| SQLite and Microsoft.Data.Sqlite | Store accounts, PDFs, extracted text, reading positions, notes, playlists, covers, and analysis results. The local database is created at `App_Data/sayfa-sesi.db` by default. |
| HTML, CSS, and vanilla JavaScript | Build the reader, library, dialogs, and responsive layout. The Web Animations API handles directional page turns. |
| PDF.js and PdfPig | PDF.js renders pages onto a browser canvas. PdfPig extracts the PDF text and supplies layout information for fixes such as detached decorative initials. |
| Ollama and Qwen | Run optional analysis and question answering locally. The app supplies numbered excerpts and checks returned source IDs before linking to the PDF. |
| HTML Audio, Web Audio, and YouTube embeds | Play catalog recordings, generate sample-reader audio, and open video cues at their assigned timestamps. |
| Server-Sent Events and browser EventSource | Send live reading position and presence updates from the server to room members. |

During upload, the server fingerprints the PDF with SHA-256 and stores its extracted text by page. PDF.js renders the original file independently of text extraction. When someone analyzes a range, the server prepares excerpts and ranks tracks by scene mood, energy, listening history, and preferences. Optional Ollama output adds detail without delaying the initial rule-based result. A room uses the file fingerprint to match copies while each reader opens their own PDF.

## What challenged me and what I learned

| Challenge | What I learned from solving it |
| --- | --- |
| **A PDF could look right and still yield broken text.** Decorative initials and line breaks split words that looked normal in the reader. | I learned to treat rendering and text extraction as separate problems. I used the PDF's letter positions to check whether a detached initial belongs to the next word, then prepared the text before sending it to the model. |
| **Finding a matching excerpt did not answer the reader's question.** A concept question could come back as a keyword match. The local model could also be slow or cite a passage it had not received. | I learned to retrieve relevant excerpts first, request a structured answer and explanation, and resolve the returned citation against known source IDs. I also learned to give the reader a useful quick result while optional model work runs. |
| **Some catalog tracks silently failed in the browser.** Several recordings used a source that stopped responding in local playback tests. | I learned to verify that playback actually starts in the reader. I moved affected tracks to accessible licensed copies and made preview errors appear next to the relevant track. |
| **Reading state had to survive different kinds of navigation.** Saved progress, synced room pages, and rapid page turns each changed what the reader showed. | I learned to keep personal progress separate from the page received from the room and to guard asynchronous PDF rendering so a slower render cannot replace a newer page. |
| **Sharing needed a clear privacy boundary.** Readers needed to find each other's playlists for the same edition while their PDFs and notes stayed private. | I learned to match books by file fingerprint and check access on the server for both playlist data and its cover image. |

My biggest takeaway was that a feature feels finished when the reader can return to it later, understand where a result came from, and tell what happened when something fails.

## Run locally

You need the **.NET 10 SDK**. The sample reader and quick analysis work without an AI model.

```bash
git clone https://github.com/erayGz/sayfa-sesi.git
cd sayfa-sesi
dotnet run --urls http://localhost:5000
```

Open [Sayfa Sesi on localhost](http://localhost:5000/). Use [My Library](http://localhost:5000/kitapligim) to add your own book.

For **Expand with AI** and **Ask My Book**, run Ollama locally and install the default models.

```bash
ollama pull qwen2.5:1.5b
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

| Optional setting | Purpose |
| --- | --- |
| `Books__Model` | Select a different installed model for chapter analysis. |
| `Books__QuestionModel` | Select a different installed model for questions. |
| `Books__GpuLayers` | Override the number of GPU layers used by Ollama. |
| `Books__AnalysisTimeoutSeconds` | Change the local model timeout. The default is 45 seconds. |

## Current limits

- Text analysis requires a readable text layer. Image-only PDFs can be read visually and need OCR before their text can be analyzed.
- Both analysis and questions use a selected range of up to eight pages. Model answers and interpretations can be wrong, so use the source-page link to check them.
- Catalog audio and YouTube playback require an internet connection. Reading rooms require each device to be able to reach the same server.
- Music credits and licenses appear in the reader. PDF.js license notices are in [wwwroot/pdfjs](wwwroot/pdfjs).
