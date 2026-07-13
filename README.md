# SurveyLab

SurveyLab e una web app statica per analizzare automaticamente questionari esportati in CSV.

## Uso

Aprire `index.html` nel browser, trascinare un file CSV oppure usare il file di esempio:

`assets/esempio-questionario.csv`

L'app legge i dati nel browser dell'utente. I file CSV non vengono caricati su server.

## Pubblicazione

Il progetto puo essere pubblicato su hosting statici come:

- GitHub Pages
- Netlify
- Vercel
- Render Static Site

Per GitHub Pages e sufficiente caricare tutti i file nella root del repository e attivare Pages dal branch principale.

## Struttura

- `index.html`: pagina principale
- `style.css`: stile dell'interfaccia
- `app.js`: logica di analisi, grafici ed esportazioni
- `assets/`: immagini e CSV di esempio
- `libs/`: librerie JavaScript locali
- `icons/`: cartella pronta per icone future
- `export/`: cartella pronta per sviluppi futuri
