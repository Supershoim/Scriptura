# Scriptura

Aplicație web (PWA) cu traduceri ale Bibliei în paralel și secțiunea **Studii**: studiile biblice expozitive ale lui Ovi, câte unul pe capitol. Scopul este un studiu, cu reprezentarea lui vizuală, pentru fiecare dintre cele 1.189 de capitole; studiile se adaugă pe parcurs. Interfața și conținutul sunt în română. Tonul cerut: „inginer către inginer”, adică direct, precis, fără umplutură.

## Comenzi

```bash
node tools/build.mjs
```

```bash
node tools/serve.mjs
```

Build-ul verifică datele și se oprește la orice problemă. Rulează-l după orice modificare și verifică în browser (http://localhost:8080) ce se vede. Detaliile despre formate sunt în `README.md`.

## Structură

- `app/js/`: module ES fără framework. `app.js` (Biblia, rutare, comutatorul Biblia/Studii), `data.js` (traduceri și date încorporate), `search.js`, `render.js`, `notes.js` (pop-up-urile de versete: `#notePopup`, folosit și de studii și vizualizări, și `#refPopup`, pentru trimiterile din interiorul lui sau din fereastra de comentarii), `tips.js` (tooltip-uri), `catalog.js` (catalogul și căutarea studiilor), `refs.js` (trimiteri din studii → pop-up), `vizcore.js` (registrul, panoul de detalii, evidențierea legată, zoom), `vizbook.js` (harta cărții, cronologia), `vizchapter.js` (harta capitolului, rețeaua de personaje și locuri, mărturiile istorice), `vizmap.js` (hărți), `visual.js` (alege desenul fiecărui bloc; tipurile vechi ale Faptelor), `richtext.js` (editarea vizuală a textului Markdown, pe blocuri: ce nu s-a atins se scrie înapoi identic), `richbar.js` (bara de formatare, comună studiilor și comentariilor), `commentview.js` (cum se arată un comentariu și „Alte referințe”), `editor.js` (editorul de studii, ciorna și regenerarea; la studii titlul, rezumatul, temele și eticheta părții), `summary.js` („Generează sumar”: alegerea modelului și a efortului, starea lucrării; rezultatul se deschide nesalvat în editor), `lock.js` (modul autorului: parola serverului local, tokenul GitHub criptat cu parola, dispozitive de încredere), `github.js` (citire, commit-uri și starea build-ului Pages prin API-ul GitHub), `studies.js` (secțiunea Studii), `comments.js` (comentariile la versete: clic dreapta / apăsare lungă, salvare prin `serve.mjs` sau API-ul GitHub, după deblocare), `studynotes.js` (notele King James Study Bible: încărcare, desen, vizualizatorul de imagini), `introduction.js` (introducerea cărții, pe fișe), `inserts.js` (inserțiile capitolului: titlurile de deasupra textului, marcajele de la versete, panoul de alături), `footnotes.js` (notele de după verset: comentarii, notele KJV și studiile care îl menționează), `place.js` (locul din pagină, păstrat la reîncărcare: rândul de sus al ecranului, nu pixeli, plus căutarea; o pagină nouă care se derulează își adaugă rândurile în `LINES`).
- `data/comments/<COD>.json`: comentariile utilizatorului, `{ "c:v": [{ date, text, format?, references?, t? }] }` (`format: "md"` la cele formatate, `references` este textul de la „Alte referințe”, tot Markdown; `tools/comments.mjs`). Sunt ale lui: nu le modifica. `tools/mentions.mjs` calculează la build ce versete menționează fiecare studiu, cu `findReferences`/`findVerses` din `refs.js`.
- `data/translations/nkjv/`: NKJV și notele NKJV Study Bible (`study/<COD>.json` pe verset, `study/<COD>.book.json` cu introducerea și inserțiile pe capitol, „Informații suplimentare”, `study/images/`), generate de `tools/import-nkjv.mjs` din PDF (`node tools/import-nkjv.mjs <pdf> GEN` importă o carte); formatul și verificarea în `tools/study-notes.mjs`. `study/index.json` este indexul notelor și inserțiilor (id stabil, versete, trimiteri; `verses` → `own`/`covers`/`cited`), de folosit de alte unelte. KJV Study Bible de dinainte (Geneza, cu notele traduse în română) e păstrată în `archive/kjv-liberty/`, în afara build-ului. Se refac doar cu importul, nu de mână; sunt protejate (doar uz personal, nu se publică). Traducerea în română: memoria `study/ro/<COD>.json`, prin `tools/translate-notes.mjs`; cuvintele biblice comentate (îngroșate) și citatele biblice sunt textul VDCC al versetului, verificat cu `tools/check-quotes.mjs` (toate cuvintele îngroșate trebuie să treacă); cuvântul KJV apare cursiv, în paranteză, doar unde nota discută traducerea engleză.
- Introducerea pe fișe: `tools/intro-parts.mjs` desparte la build textul tipărit în secțiuni, schiță și cronologie, fără să schimbe cuvinte (build-ul numără literele); `study/facts.json`, scris de mână, ține autorul și data pe scurt, fiecare cu fragmentele din introducere pe care se sprijină (`from`), căutate de build.
- `data/atlas/`: registrul comun (personaje, locuri, evenimente, imagini, harta). Formatul vizualizărilor: începutul lui `tools/visual-spec.mjs`.
- Importurile între module se scriu pe un singur rând (`import { a } from './x.js';`): `tools/build.mjs` le transformă în `Scriptura.html`. Un modul nou se adaugă în `MODULES`, în ordinea dependențelor.
- `data/studies/<COD>/`: `studies.json`, textele `.md`, vizualizările `.visual.json` și fișierele folosite de ele (de ex. `harta-med.json`).
- Rute: `#/JHN/3/16` (Biblia), `#/JHN/3/16-18,20` (mai multe versete marcate), `#/DAN/sumar/schita` (introducerea cărții, la o fișă), `#/ROM/1/info/2` (capitolul cu a doua inserție deschisă), `#/studii`, `#/studii/ROM` (o carte), `#/studii/ROM/2` (un studiu), `#/studii/ROM/2/2` (a doua parte), `#/studii/ROM/2/vizual`, `#/studii/ROM/2/sumar` (sumarul).

## Reguli de conținut (nenegociabile)

Proiectul e un studiu biblic baptist neoprotestant, cu reguli stricte de verificabilitate:

- **Textul biblic** vine doar din `data/translations/` (extras din PDF-urile Biblia-VDCC, Biblia-NTR și The New King James Version Study Bible ale utilizatorului). Nu scrie niciodată text biblic din memorie. Orice citat nou dintr-un studiu sau dintr-o vizualizare se verifică în date, cu un script, înainte de a fi pus în aplicație.
- **Studiile** din `data/studies` sunt preluate cuvânt cu cuvânt din conversațiile utilizatorului. Nu le rescrie, nu le rezuma și nu le „corecta”. Build-ul le transformă în HTML fără să le modifice textul (doar legăturile spre alte studii devin rute în aplicație).
- **Surse și linkuri:** nu genera linkuri și nu atribui afirmații fără o sursă reală. Unde ceva e deducție, marchează explicit („lectură de lucru”, „deducție”). Pozițiile disputate (de exemplu data și locul Galatenilor) se prezintă cu alternative.
- **Vizualizări:** etichetele și tooltip-urile au trimiteri verificate în VDCC. Numele de locuri urmează VDCC (Neapolis, Siracusa, Puzole). Cronologia: singura ancoră fixă e Galion (51–52, inscripția de la Delfi); restul datelor sunt aproximative și se prezintă ca atare.
- **Drepturi:** VDCC, NTR și studiile nu se publică (GitHub Pages public) fără acordul utilizatorului.

## Vizualizările (accentul aplicației)

Aplicația pune prezentarea vizuală înaintea textului. Standardul, verificat de build:
- **Carte** (`book.visual.json`): `book-map` (sus mesajul cărții în 100–150 de cuvinte, `about`; cele două jumătăți și 4–8 secțiuni cheie, `parts`, o structură simplificată; legături între capitole cu etichetă vizibilă de cel mult 5 cuvinte și explicație în panou; acoperirea pe capitole, rezumat de 30–40 de cuvinte pentru fiecare capitol; capitolele fără studiu au rezumat marcat `"status": "în lucru"`), `timeline` (verde doar când un izvor antic primar fixează data, altfel portocaliu; fiecare dată are sursă; pe lângă evenimentele cărții: profeții anterioare `prophecy` cu `fulfils`, împliniri ulterioare `fulfilment`, evenimente majore `major`; golurile de peste 40 de ani se comprimă), `network` (personaje și locuri, cu legături spre alte cărți; prorocii au `kind: "proroc"`; fiecare personaj are, unde se poate, `image`, un portret cu licență liberă, `kind: "portrait"` în `images.json`).
- **Capitol** (`<nume>.visual.json`): `chapter-map` (ideea principală și cum se leagă în capitol, carte și Biblie), `network`.
- **Ocazional**: `map` oriunde sunt călătorii sau evenimente legate de locuri (traseele se calculează realist, nu ca linii drepte; grupuri de trasee ca straturi, `layers`, de ex. valurile exilului și întoarcerile), `history` (imagini cu licență liberă, prin `tools/commons.mjs`, cu sursă, autor și licență).

- **General**: sub titlul fiecărui bloc, mesajul a ceea ce arată diagrama despre text (`message`, 30–90 de cuvinte, scris din datele vizualizării și din studiu; la harta cărții ține locul lui `about`); cum se citește fiecare bloc (100–150 de cuvinte, în panou, la butonul „?” de lângă titlu; `data/atlas/visual-help.json` pe tip sau `about` pe bloc); `note` și legendele apar dedesubt, cu litere mici; tranzițiile respectă `prefers-reduced-motion`.

Textele vizualizărilor (rezumate, idei, legături, legende) se scriu în fișierele de date, nu în cod. Un tip nou de reprezentare se adaugă ca funcție de desen în `app/js/viz*.js` (întoarce `{ html, mount }`), în `RENDER` din `visual.js` și în `VISUAL_TYPES` (cu verificări) din `tools/visual-spec.mjs`.

## Cum adaugi un studiu

1. Pune fișierele în `data/studies/<COD>/`: partea principală `.md`, părțile suplimentare (`…-intrebari.md` etc.) și vizualizarea `.visual.json`.
2. Adaugă intrarea în `data/studies/<COD>/studies.json` (`chapter`, `date`, `title`, `summary`, `themes`, `parts`, `visual`, opțional `covers`). Titlul se scrie fără ghilimele, și când e un citat (la fel în primul rând al textului), și fără cuvântul „tovarăși” (se folosește „colaboratori” sau „însoțitori”, după context). Actualizează rezumatul capitolului în `book.visual.json` și scoate `"status": "în lucru"`.
3. Sumarul, când există: fișierul `<nume>-sumar.md` lângă studiu și câmpul `"sumar": "<nume>-sumar.md"` în intrarea studiului. Fila „Sumar” apare la toate studiile; fără fișier spune că sumarul e în lucru. Sumarul nu face vizualizările „neactualizate”. Îl poate scrie și „Generează sumar” (`tools/summary.mjs`: Claude Code pe calculator, răspuns pe schemă, versetele cheie puse din VDCC, nimic salvat fără autor); regulile de stil cerute de utilizator stau în `STYLE`, tot acolo. Un model indisponibil trece la următorul, niciodată singur pe Fable.
4. Adaugă în `data/atlas/` personajele, locurile, evenimentele și imaginile noi.
5. Rulează `node tools/build.mjs`, apoi `node tools/visuals.mjs stamp <COD> <capitol>` (și `book`), și deschide studiul în browser.

## Editare și regenerare

- Tot ce scrie (Editează, Regenerează, importul, comentariile) e ascuns vizitatorilor: clasa `author-only`, vizibilă doar cât timp editarea e deschisă (`body[data-author]`, `lock.js`). Intrarea e discretă: „Acces autor”, la sfârșitul ferestrei „Ajutor”, sau Ctrl+Shift+E. Parola o alege utilizatorul: pe calculator o păstrează serverul local (hash în `.editor.json`, în afara git) și fără ea `serve.mjs` nu citește și nu scrie nimic; pe site deblochează tokenul GitHub. Un buton nou care scrie primește `author-only`. Nu cere și nu seta parola în locul lui.
- Utilizatorul poate edita orice parte și orice vizualizare din aplicație. Modificările lui manuale se respectă, inclusiv formatarea din text (`<span style>`, `<u>`, `<mark>`).
- Când textul unui studiu se schimbă, vizualizarea devine „neactualizată”. „Regenerează” o pune în `data/studies/regenerate.json`; comanda `/regenerate-visuals` (`.claude/skills/regenerate-visuals/`) le reface.

## Design

- Paleta, fonturile și componentele sunt cele ale Scriptura (tokenurile din `:root` în `app/styles.css`). Orice culoare nouă primește o variantă pentru modul întunecat, în ambele blocuri (`prefers-color-scheme` și `[data-theme="dark"]`).
- Rolul culorilor: roșul rubricat (`--vnum`) arată unde ești în Scriptură (numere de capitol și verset), verdele (`--green`) ce poți face, ocrul (`--gold`) ce e legat de text (studii). Serifele (`--serif`) sunt pentru textul de citit, fontul interfeței (`--sans`, `--display`) pentru restul. Doar fonturi de sistem: aplicația merge offline.
- Barele fixe: sus secțiunea, capitolul și căutarea (`--top`); pe telefon capitolul trece jos (`--bottom`), iar barele se ascund la derulare (`watchScroll` în `app.js`). Setările de afișare stau numai în panoul „Aa” (`#viewPanel`), acțiunile pe verset în `#verseBar`. Pozițiile lipicioase folosesc variabilele, nu valori în px. Iconițele: `<symbol>` în `index.html`, `icon()` din `util.js`.
- Logo-ul este „Scriptura:”, numele urmat de semnul care desparte capitolul de verset, cu punctele în roșul rubricat (`.logo` în `index.html`, litere ca forme fixe); „S:” (`.logo.short`) e forma scurtă, pe ecrane sub 375 px și ca iconiță. La o schimbare a desenului se refac `icon.svg` și cele trei PNG-uri din `app/icons/`.
- Mișcarea arată ce s-a schimbat și trece prin `animate`/`slideIn` din `util.js` (respectă `prefers-reduced-motion`): capitolul intră din partea în care se află, cele două puncte din logo tresar, studiul și cardurile urcă la deschidere. Nimic nu se animă la tastare sau la redesenarea aceluiași capitol.
- Schimbările mari se desenează ca o singură mișcare prin `transition(fel, schimbare)` din `util.js` (View Transitions; unde lipsesc sau la mișcare redusă, schimbarea se face direct). Primesc nume (`view-transition-name`, sub `[data-move="…"]` în `styles.css`) doar elementele cât fereastra: un capitol întreg ar fi captat pe toată lungimea și ar întârzia mișcarea.
- Introducerea cărții: coperta în culoarea cărții cu numele fișelor, fișa deschisă „tăiată” din ea (`.sh-pill` alunecă la cea aleasă). Pe telefon fișele stau pe un rând lipicios și se schimbă și prin glisare.
- Inserțiile se deschid lângă text (`#insertPanel`), pe telefon ca foaie de jos care se trage în jos ca să se închidă. La deschidere și închidere versetul citit rămâne pe loc (`keepPlace`); „Înapoi” închide panoul.
- Pagina Studii este „Raftul” (`studies.js`): `#studyShelf`, un cotor pe carte (lățimea și înălțimea după numărul de capitole, umplerea după câte au studiu), desenat o singură dată, și `#studySpread`, cartea deschisă: la `#/studii` acoperirea Bibliei și studiile recente, la `#/studii/ROM` capitolele și studiile cărții, apoi vizualizarea ei. Căutarea și temele arată rezultatele în locul raftului. Culorile `--t-*` deosebesc grupurile de cărți (cotorul, coperta și cuprinsul unui studiu din grup) și nu se folosesc pentru altceva.
- Un studiu se deschide pe o copertă în culoarea cotorului (`#studyOpening`): numărul capitolului, titlul, teza sau rezumatul, temele, părțile ca file. `liftOpening` mută acolo titlul identic, teza și indexul tematic din text, ca să nu apară de două ori; cuvintele rămân neschimbate. Textul stă direct pe pagină și ocupă toată lățimea disponibilă, la orice mărime a fontului (cerința utilizatorului: fără limită în `em` sau px); figurile SVG au cel mult 920 px, centrate. `follow` ține linia de lectură de sub bară, secțiunea curentă și locul de reluare (`scriptura:places`). Sub 1100 px cuprinsul este o foaie deschisă din numele capitolului (`#studyContents`).
- În Studii există mereu un drum înapoi: „Înapoi” în bară (la carte), firul `#studyCrumbs`, iar „Studii” apăsat din secțiune duce la prima ei pagină.
- În HTML, niciun text sub 12,5 px; pe telefon, ținte de atins de cel puțin 44 px.
- Fără derulare orizontală pe telefon: figurile încap în lățimea ecranului (fără `min-width` pe SVG) și se măresc din butoanele de sub ele (`zoomFigures`), iar diagramele din caractere (`pre`) își micșorează textul (`fitDiagrams`). Doar tabelele late se derulează, în `.tablebox`.
- Focus vizibil la tastatură; tooltip-urile apar și la focus; elementele clicabile din SVG au `role="button"` și `tabindex="0"`.
