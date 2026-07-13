const state = {
  fileName: "",
  rows: [],
  headers: [],
  questions: [],
  charts: new Map(),
  showCharts: true,
  sortMode: "original",
  query: ""
};

const palette = ["#286f9d", "#3f8f68", "#d58b35", "#c85b56", "#7b6fb0", "#5d8c91", "#bf6f4d", "#6a7d8f"];
const likertOrder = ["molto negativo", "negativo", "scarso", "insufficiente", "neutro", "sufficiente", "positivo", "buono", "molto positivo", "ottimo"];
const stopWords = new Set("a ad al allo ai agli alla alle con col da dal dello dei degli della delle di del e ed gli i il in la le lo ma mi ne nel nello nei negli nella nelle o per più su sul sulla tra un una uno che chi cui come non sono hai ha ho abbiamo avete hanno essere stato stata stati state molto poco anche".split(" "));

const els = {
  input: document.querySelector("#csvInput"),
  selectButton: document.querySelector("#selectFileButton"),
  dropzone: document.querySelector("#dropzone"),
  fileSummary: document.querySelector("#fileSummary"),
  fileName: document.querySelector("#fileName"),
  recordCount: document.querySelector("#recordCount"),
  columnCount: document.querySelector("#columnCount"),
  reportRoot: document.querySelector("#reportRoot"),
  summaryGrid: document.querySelector("#summaryGrid"),
  questions: document.querySelector("#questionsContainer"),
  search: document.querySelector("#questionSearch"),
  toggleCharts: document.querySelector("#toggleCharts"),
  sortAlpha: document.querySelector("#sortAlpha"),
  sortOriginal: document.querySelector("#sortOriginal")
};

document.addEventListener("DOMContentLoaded", init);

/** Initializes all application event handlers. */
function init() {
  els.selectButton.addEventListener("click", () => els.input.click());
  els.input.addEventListener("change", event => {
    const [file] = event.target.files;
    if (file) loadCsvFile(file);
  });

  ["dragenter", "dragover"].forEach(type => {
    els.dropzone.addEventListener(type, event => {
      event.preventDefault();
      els.dropzone.classList.add("is-dragging");
    });
  });

  ["dragleave", "drop"].forEach(type => {
    els.dropzone.addEventListener(type, event => {
      event.preventDefault();
      els.dropzone.classList.remove("is-dragging");
    });
  });

  els.dropzone.addEventListener("drop", event => {
    const [file] = event.dataTransfer.files;
    if (file) loadCsvFile(file);
  });

  els.search.addEventListener("input", event => {
    state.query = event.target.value.trim().toLowerCase();
    renderQuestions();
  });

  els.toggleCharts.addEventListener("click", () => {
    state.showCharts = !state.showCharts;
    els.toggleCharts.classList.toggle("is-active", state.showCharts);
    els.toggleCharts.setAttribute("aria-pressed", String(state.showCharts));
    renderQuestions();
  });

  els.sortAlpha.addEventListener("click", () => setSortMode("alpha"));
  els.sortOriginal.addEventListener("click", () => setSortMode("original"));

  document.querySelectorAll("[data-export]").forEach(button => {
    button.addEventListener("click", () => exportReport(button.dataset.export));
  });
}

/** Reads a CSV file and launches the analysis workflow. */
function loadCsvFile(file) {
  if (!file.name.toLowerCase().endsWith(".csv")) {
    alert("Seleziona un file CSV valido.");
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result || "");
    const parsed = parseCsv(text);
    if (!parsed.rows.length || !parsed.headers.length) {
      alert("Il file non contiene dati leggibili.");
      return;
    }

    state.fileName = file.name;
    state.headers = parsed.headers;
    state.rows = parsed.rows;
    state.questions = analyzeQuestions(parsed.headers, parsed.rows);
    updateFileSummary();
    renderDashboard();
    els.reportRoot.hidden = false;
    els.reportRoot.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  reader.readAsText(file, "UTF-8");
}

/** Parses CSV text with PapaParse when available, otherwise with an internal parser. */
function parseCsv(text) {
  if (window.Papa) {
    const result = Papa.parse(text, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
      transformHeader: header => cleanText(header)
    });
    const headers = result.meta.fields.filter(Boolean);
    return { headers, rows: result.data.filter(row => Object.values(row).some(value => cleanText(value))) };
  }

  const delimiter = detectDelimiter(text);
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter(Boolean);
  const headers = splitCsvLine(lines.shift() || "", delimiter).map(cleanText);
  const rows = lines.map(line => {
    const cells = splitCsvLine(line, delimiter);
    return headers.reduce((row, header, index) => {
      row[header] = cells[index] || "";
      return row;
    }, {});
  });
  return { headers, rows };
}

/** Guesses the CSV delimiter from the first rows. */
function detectDelimiter(text) {
  const firstLines = text.split(/\r?\n/).slice(0, 5).join("\n");
  return [",", ";", "\t"].sort((a, b) => countChar(firstLines, b) - countChar(firstLines, a))[0];
}

/** Splits a CSV row while respecting quoted cells. */
function splitCsvLine(line, delimiter) {
  const cells = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells.map(cleanText);
}

/** Counts occurrences of a character in a string. */
function countChar(text, char) {
  return text.split(char).length - 1;
}

/** Normalizes a value for display and analysis. */
function cleanText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

/** Builds question metadata and statistics for every non-timestamp column. */
function analyzeQuestions(headers, rows) {
  return headers
    .map((header, index) => analyzeColumn(header, rows, index))
    .filter(question => !question.isTimestamp);
}

/** Analyzes a single CSV column and assigns its semantic type. */
function analyzeColumn(header, rows, index) {
  const values = rows.map(row => cleanText(row[header]));
  const filled = values.filter(Boolean);
  const lowerHeader = header.toLowerCase();
  const isTimestamp = /timestamp|data\/ora|ora di invio|data invio|date submitted|submitted at/.test(lowerHeader);
  const type = detectColumnType(header, filled);
  const question = {
    id: `q-${index}`,
    index,
    title: header,
    values,
    filled,
    missing: values.length - filled.length,
    type,
    isTimestamp
  };

  if (type === "text") return { ...question, textStats: getTextStats(filled) };
  if (type === "number") return { ...question, numberStats: getNumberStats(filled) };
  if (type === "date") return { ...question, dateStats: getDateStats(filled) };
  return { ...question, categories: getCategoryStats(filled, type) };
}

/** Detects the best question type from header and values. */
function detectColumnType(header, values) {
  if (!values.length) return "text";
  const lowerHeader = header.toLowerCase();
  const sample = values.slice(0, 250);
  const numericRatio = sample.filter(isNumeric).length / sample.length;
  const dateRatio = sample.filter(isDateLike).length / sample.length;
  const multipleRatio = sample.filter(value => /[,;|]/.test(value) && value.length < 160).length / sample.length;
  const unique = new Set(values.map(normalizeCategory));
  const uniqueRatio = unique.size / values.length;
  const avgLength = sample.reduce((sum, value) => sum + value.length, 0) / sample.length;
  const likert = isLikertColumn(lowerHeader, values);

  if (dateRatio > 0.82) return "date";
  if (numericRatio > 0.88) return "number";
  if (likert) return "likert";
  if (multipleRatio > 0.35) return "multiple";
  if (uniqueRatio > 0.78 && avgLength > 24) return "text";
  if (unique.size <= Math.max(12, values.length * 0.28) && avgLength < 80) return "single";
  return "text";
}

/** Checks whether a column resembles a Likert scale. */
function isLikertColumn(header, values) {
  const likertHeader = /scala|likert|valut|soddisf|accordo|giudizio|rating|punteggio/.test(header);
  const normalized = values.map(normalizeCategory);
  const known = normalized.filter(value => likertOrder.some(item => value.includes(item)) || /^[1-5]$|^[1-7]$|^[1-10]$/.test(value));
  return known.length / values.length > 0.65 || (likertHeader && new Set(normalized).size <= 10);
}

/** Tells whether a value can be safely read as a number. */
function isNumeric(value) {
  return value !== "" && !Number.isNaN(Number(String(value).replace(",", ".")));
}

/** Tells whether a value resembles a date. */
function isDateLike(value) {
  if (!value || isNumeric(value)) return false;
  const parsed = Date.parse(value.replace(/(\d{2})\/(\d{2})\/(\d{4})/, "$3-$2-$1"));
  return !Number.isNaN(parsed);
}

/** Normalizes category labels for grouping. */
function normalizeCategory(value) {
  return cleanText(value).toLowerCase();
}

/** Calculates category frequencies and percentages. */
function getCategoryStats(values, type) {
  const counts = new Map();
  values.forEach(value => {
    const parts = type === "multiple" ? value.split(/[,;|]/).map(cleanText).filter(Boolean) : [value];
    parts.forEach(part => counts.set(part, (counts.get(part) || 0) + 1));
  });
  const total = Array.from(counts.values()).reduce((sum, count) => sum + count, 0) || 1;
  let items = Array.from(counts, ([label, count]) => ({ label, count, percent: (count / total) * 100 }));
  if (type === "likert") items = sortLikert(items);
  else items.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "it"));
  return { total, items };
}

/** Sorts Likert labels in a meaningful ascending order. */
function sortLikert(items) {
  return items.sort((a, b) => likertScore(a.label) - likertScore(b.label));
}

/** Converts a Likert label to an ordinal score. */
function likertScore(label) {
  const normalized = normalizeCategory(label);
  const numeric = Number(normalized.replace(",", "."));
  if (!Number.isNaN(numeric)) return numeric;
  const index = likertOrder.findIndex(item => normalized.includes(item));
  return index === -1 ? 99 : index;
}

/** Computes descriptive statistics for numeric answers. */
function getNumberStats(values) {
  const nums = values.map(value => Number(value.replace(",", "."))).filter(value => !Number.isNaN(value));
  const sorted = [...nums].sort((a, b) => a - b);
  const total = nums.length || 1;
  const mean = nums.reduce((sum, value) => sum + value, 0) / total;
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  return { nums, mean, min, max, median: sorted[Math.floor(sorted.length / 2)] ?? 0, bins: buildHistogram(nums) };
}

/** Groups numeric values into histogram bins. */
function buildHistogram(nums) {
  if (!nums.length) return [];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const binCount = Math.min(12, Math.max(5, Math.round(Math.sqrt(nums.length))));
  const width = (max - min || 1) / binCount;
  const bins = Array.from({ length: binCount }, (_, index) => ({
    label: `${formatNumber(min + width * index)} - ${formatNumber(min + width * (index + 1))}`,
    count: 0
  }));
  nums.forEach(value => {
    const index = Math.min(binCount - 1, Math.floor((value - min) / width));
    bins[index].count += 1;
  });
  return bins;
}

/** Aggregates date answers by day. */
function getDateStats(values) {
  const counts = new Map();
  values.forEach(value => {
    const date = parseDate(value);
    if (!date) return;
    const key = date.toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return Array.from(counts, ([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Parses common date formats. */
function parseDate(value) {
  const cleaned = cleanText(value).replace(/(\d{2})\/(\d{2})\/(\d{4})/, "$3-$2-$1");
  const date = new Date(cleaned);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Computes text answer metrics and word frequencies. */
function getTextStats(values) {
  const words = new Map();
  const lengths = values.map(value => value.length);
  values.forEach(value => {
    value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).forEach(word => {
      if (word.length < 3 || stopWords.has(word)) return;
      words.set(word, (words.get(word) || 0) + 1);
    });
  });
  return {
    count: values.length,
    averageLength: lengths.reduce((sum, value) => sum + value, 0) / (lengths.length || 1),
    words: Array.from(words, ([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count).slice(0, 40)
  };
}

/** Updates the file metadata displayed below the upload area. */
function updateFileSummary() {
  els.fileName.textContent = state.fileName;
  els.recordCount.textContent = formatNumber(state.rows.length);
  els.columnCount.textContent = formatNumber(state.headers.length);
  els.fileSummary.hidden = false;
}

/** Renders summary cards and the question sections. */
function renderDashboard() {
  renderSummary();
  renderQuestions();
}

/** Renders the dashboard KPI cards. */
function renderSummary() {
  const totalCells = state.rows.length * state.questions.length || 1;
  const missing = state.questions.reduce((sum, question) => sum + question.missing, 0);
  const completeRows = state.rows.filter(row => state.questions.every(question => cleanText(row[question.title]))).length;
  const cards = [
    ["Partecipanti", formatNumber(state.rows.length)],
    ["Domande analizzate", formatNumber(state.questions.length)],
    ["Risposte complete", `${Math.round((completeRows / (state.rows.length || 1)) * 100)}%`],
    ["Valori mancanti", `${formatNumber(missing)} (${Math.round((missing / totalCells) * 100)}%)`]
  ];

  els.summaryGrid.innerHTML = "";
  const template = document.querySelector("#summaryCardTemplate");
  cards.forEach(([label, value]) => {
    const node = template.content.cloneNode(true);
    node.querySelector("span").textContent = label;
    node.querySelector("strong").textContent = value;
    els.summaryGrid.appendChild(node);
  });
}

/** Renders all visible question cards according to search and sort filters. */
function renderQuestions() {
  state.charts.forEach(chart => chart.dispose());
  state.charts.clear();
  els.questions.innerHTML = "";

  const questions = getVisibleQuestions();
  if (!questions.length) {
    els.questions.innerHTML = '<div class="empty-state">Nessuna domanda corrisponde alla ricerca.</div>';
    return;
  }

  const template = document.querySelector("#questionTemplate");
  questions.forEach(question => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.dataset.questionId = question.id;
    node.querySelector(".question-type").textContent = typeLabel(question.type);
    node.querySelector("h2").textContent = question.title;
    node.querySelector(".collapse-button").addEventListener("click", event => toggleQuestionBody(event.currentTarget, node));
    node.querySelectorAll("[data-question-export]").forEach(button => {
      if (question.type === "text" && button.dataset.questionExport !== "pdf") {
        button.disabled = true;
        button.title = "Le domande aperte non hanno un grafico esportabile";
      }
      button.addEventListener("click", () => exportQuestion(question, button.dataset.questionExport, node));
    });
    renderQuestionBody(question, node.querySelector(".question-body"));
    els.questions.appendChild(node);
  });
}

/** Returns questions filtered by search query and selected ordering. */
function getVisibleQuestions() {
  const filtered = state.questions.filter(question => question.title.toLowerCase().includes(state.query));
  if (state.sortMode === "alpha") return filtered.sort((a, b) => a.title.localeCompare(b.title, "it"));
  return filtered.sort((a, b) => a.index - b.index);
}

/** Renders one question body with chart, tables, comments, or text analysis. */
function renderQuestionBody(question, body) {
  if (question.type === "text") {
    body.appendChild(renderTextAnalysis(question));
    return;
  }

  if (state.showCharts) {
    const chartEl = document.createElement("div");
    chartEl.className = "chart";
    body.appendChild(chartEl);
    requestAnimationFrame(() => renderChart(question, chartEl));
  }

  body.appendChild(renderComment(question));
  body.appendChild(renderStatsBlock(question));
}

/** Creates the text-analysis block for open questions. */
function renderTextAnalysis(question) {
  const wrap = document.createElement("div");
  const stats = question.textStats;
  wrap.innerHTML = `
    <p class="comment">Domanda aperta: ${formatNumber(stats.count)} risposte, lunghezza media ${Math.round(stats.averageLength)} caratteri.</p>
    <div class="word-cloud">${stats.words.slice(0, 25).map(item => `<span style="font-size:${Math.min(34, 13 + item.count * 4)}px">${escapeHtml(item.word)}</span>`).join("") || "Nessuna parola frequente disponibile."}</div>
    <ul class="answers-list">${question.filled.slice(0, 250).map(value => `<li>${escapeHtml(value)}</li>`).join("")}</ul>
  `;
  return wrap;
}

/** Renders a chart with Apache ECharts using SVG for exportability. */
function renderChart(question, element) {
  if (!window.echarts) {
    element.innerHTML = '<p class="empty-state">Libreria grafici non disponibile. Le statistiche restano consultabili in tabella.</p>';
    return;
  }

  const chart = echarts.init(element, null, { renderer: "svg" });
  chart.setOption(getChartOption(question));
  state.charts.set(question.id, chart);
  window.addEventListener("resize", () => chart.resize(), { passive: true });
}

/** Selects the most appropriate chart configuration for a question. */
function getChartOption(question) {
  if (question.type === "number") return histogramOption(question);
  if (question.type === "date") return dateOption(question);
  if (question.type === "likert") return categoryBarOption(question, false);
  const many = question.categories.items.length > 6;
  return many ? categoryBarOption(question, true) : pieOption(question);
}

/** Creates a pie chart option for low-cardinality categories. */
function pieOption(question) {
  const data = question.categories.items.map(item => ({ name: item.label, value: item.count }));
  return baseOption({
    legend: { bottom: 0, type: "scroll" },
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
    series: [{
      type: "pie",
      radius: ["38%", "68%"],
      center: ["50%", "45%"],
      data,
      label: { formatter: "{b}\n{d}%" }
    }]
  });
}

/** Creates an ordered bar chart option for categories. */
function categoryBarOption(question, horizontal) {
  const items = question.categories.items;
  const labels = items.map(item => item.label);
  const values = items.map(item => item.count);
  const option = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: value => `${value} risposte` },
    grid: { left: horizontal ? 130 : 48, right: 24, top: 28, bottom: horizontal ? 38 : 88, containLabel: true },
    xAxis: horizontal ? { type: "value" } : { type: "category", data: labels, axisLabel: { rotate: 28 } },
    yAxis: horizontal ? { type: "category", data: labels, inverse: question.type !== "likert" } : { type: "value" },
    series: [{
      type: "bar",
      data: values.map((value, index) => ({ value, itemStyle: { color: question.type === "likert" ? likertColor(index, values.length) : palette[index % palette.length] } })),
      label: { show: true, position: horizontal ? "right" : "top", formatter: params => `${params.value}` }
    }]
  };
  return baseOption(option);
}

/** Creates a histogram option for numeric answers. */
function histogramOption(question) {
  const bins = question.numberStats.bins;
  return baseOption({
    tooltip: { trigger: "axis" },
    grid: { left: 56, right: 24, top: 28, bottom: 90, containLabel: true },
    xAxis: { type: "category", data: bins.map(bin => bin.label), axisLabel: { rotate: 28 } },
    yAxis: { type: "value" },
    series: [{ type: "bar", data: bins.map(bin => bin.count), itemStyle: { color: "#286f9d" }, label: { show: true, position: "top" } }]
  });
}

/** Creates a line chart option for dates. */
function dateOption(question) {
  return baseOption({
    tooltip: { trigger: "axis" },
    grid: { left: 56, right: 24, top: 28, bottom: 72, containLabel: true },
    xAxis: { type: "category", data: question.dateStats.map(item => item.date), axisLabel: { rotate: 28 } },
    yAxis: { type: "value" },
    series: [{ type: "line", smooth: true, areaStyle: {}, data: question.dateStats.map(item => item.count), itemStyle: { color: "#3f8f68" } }]
  });
}

/** Applies common chart styling. */
function baseOption(option) {
  return {
    color: palette,
    textStyle: { fontFamily: "Inter, system-ui, sans-serif", color: "#17212b" },
    animationDuration: 450,
    ...option
  };
}

/** Returns a red-to-green color for Likert bars. */
function likertColor(index, total) {
  const colors = ["#c85b56", "#d77c50", "#d6a142", "#86a96a", "#3f8f68"];
  return colors[Math.round((index / Math.max(1, total - 1)) * (colors.length - 1))];
}

/** Creates the automatic comment for a question. */
function renderComment(question) {
  const p = document.createElement("p");
  p.className = "comment";
  p.textContent = getAutomaticComment(question);
  return p;
}

/** Generates a readable automatic insight from question statistics. */
function getAutomaticComment(question) {
  if (question.type === "text") {
    const stats = question.textStats;
    return `Domanda aperta con ${formatNumber(stats.count)} risposte e lunghezza media di ${Math.round(stats.averageLength)} caratteri.`;
  }
  if (question.type === "number") {
    const stats = question.numberStats;
    return `Le risposte numeriche hanno media ${formatNumber(stats.mean)}, mediana ${formatNumber(stats.median)} e valori tra ${formatNumber(stats.min)} e ${formatNumber(stats.max)}.`;
  }
  if (question.type === "date") {
    const peak = [...question.dateStats].sort((a, b) => b.count - a.count)[0];
    return peak ? `Il giorno con più risposte è ${peak.date}, con ${peak.count} invii registrati.` : "Non sono presenti date sufficienti per stimare un andamento.";
  }
  if (question.type === "likert") {
    const sentiment = getLikertSentiment(question.categories.items);
    if (sentiment.positive >= 60) return `La maggioranza dei partecipanti (${Math.round(sentiment.positive)}%) ha espresso un giudizio positivo.`;
    if (sentiment.negative >= 45) return `Una quota rilevante di partecipanti (${Math.round(sentiment.negative)}%) ha espresso un giudizio critico.`;
  }

  const items = [...question.categories.items].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "it"));
  const top = items[0];
  const second = items[1];
  if (!top) return "Non sono presenti risposte sufficienti per generare un commento automatico.";
  if (top.percent >= 60) return `La maggioranza dei partecipanti (${Math.round(top.percent)}%) ha scelto "${top.label}".`;
  if (second && Math.abs(top.percent - second.percent) <= 8) return "Le risposte risultano distribuite in modo abbastanza uniforme tra le opzioni principali.";
  return `L'opzione più frequente è "${top.label}" con il ${Math.round(top.percent)}% delle risposte.`;
}

/** Estimates positive and negative shares for Likert-style answers. */
function getLikertSentiment(items) {
  return items.reduce((acc, item) => {
    const label = normalizeCategory(item.label);
    if (/positivo|buono|ottimo|soddisf|sufficiente|[4-9]|10/.test(label)) acc.positive += item.percent;
    if (/negativo|scarso|insufficiente|pessimo|[1-2]/.test(label)) acc.negative += item.percent;
    return acc;
  }, { positive: 0, negative: 0 });
}

/** Builds a labeled statistics block for one question. */
function renderStatsBlock(question) {
  const block = document.createElement("section");
  block.className = "stats-block";
  block.innerHTML = `
    <div class="stats-block-head">
      <span>Tabella risposte</span>
      <strong>${escapeHtml(question.title)}</strong>
    </div>
  `;
  block.appendChild(renderStatsTable(question));
  return block;
}

/** Builds a statistics table for non-text questions. */
function renderStatsTable(question) {
  const table = document.createElement("table");
  table.className = "stats-table";
  if (question.type === "number") {
    const stats = question.numberStats;
    table.innerHTML = `
      <thead><tr><th>Indicatore</th><th>Valore</th></tr></thead>
      <tbody>
        <tr><td>Media</td><td>${formatNumber(stats.mean)}</td></tr>
        <tr><td>Mediana</td><td>${formatNumber(stats.median)}</td></tr>
        <tr><td>Minimo</td><td>${formatNumber(stats.min)}</td></tr>
        <tr><td>Massimo</td><td>${formatNumber(stats.max)}</td></tr>
        <tr><td>Risposte mancanti</td><td>${formatNumber(question.missing)}</td></tr>
      </tbody>`;
    return table;
  }

  const rows = question.type === "date"
    ? question.dateStats.map(item => ({ label: item.date, count: item.count, percent: (item.count / question.filled.length) * 100 }))
    : question.categories.items;
  table.innerHTML = `
    <thead><tr><th>Risposta</th><th>Frequenza</th><th>Percentuale</th></tr></thead>
    <tbody>${rows.map(item => `<tr><td>${escapeHtml(item.label || item.date)}</td><td>${formatNumber(item.count)}</td><td>${Math.round(item.percent || 0)}%</td></tr>`).join("")}</tbody>`;
  return table;
}

/** Collapses or expands a question body. */
function toggleQuestionBody(button, card) {
  const body = card.querySelector(".question-body");
  const open = !body.hidden;
  body.hidden = open;
  button.textContent = open ? "Mostra" : "Nascondi";
  button.setAttribute("aria-expanded", String(!open));
}

/** Sets the current question sort mode. */
function setSortMode(mode) {
  state.sortMode = mode;
  els.sortAlpha.classList.toggle("is-active", mode === "alpha");
  els.sortOriginal.classList.toggle("is-active", mode === "original");
  renderQuestions();
}

/** Dispatches report export actions. */
async function exportReport(type) {
  if (!state.rows.length) return;
  if (type === "pdf") return exportPdf();
  if (type === "excel") return exportExcel();
  if (type === "ppt") return exportPowerPoint();
  if (type === "png") return exportCharts("png");
  if (type === "svg") return exportCharts("svg");
  if (type === "html") return exportHtml();
}

/** Exports the complete report to a generated PDF document. */
async function exportPdf() {
  const JsPDF = getPdfConstructor();
  if (!JsPDF) {
    alert("La libreria PDF non è disponibile. Ricarica la pagina e riprova.");
    return;
  }

  const doc = new JsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  addPdfCover(doc);
  addPdfIndex(doc, state.questions);
  addPdfSummary(doc);

  for (let index = 0; index < state.questions.length; index += 1) {
    await addQuestionToPdf(doc, state.questions[index], index + 1, true);
  }

  doc.save("SurveyLab-report.pdf");
}

/** Exports workbook sheets with raw data and analyzed statistics. */
function exportExcel() {
  if (!window.XLSX) {
    downloadText("SurveyLab-report.csv", toCsv(state.rows, state.headers), "text/csv");
    return;
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.rows), "Dati");
  const stats = state.questions.flatMap(question => questionRowsForExport(question));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stats), "Statistiche");
  XLSX.writeFile(wb, "SurveyLab-report.xlsx");
}

/** Exports one PowerPoint slide for each question. */
function exportPowerPoint() {
  if (!window.pptxgen) {
    alert("PptxGenJS non è disponibile. Verifica la connessione o copia la libreria nella cartella libs.");
    return;
  }
  const pptx = new pptxgen();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "SurveyLab";

  const cover = pptx.addSlide();
  cover.background = { color: "F5F8FA" };
  cover.addText("SurveyLab", { x: 0.6, y: 0.6, w: 8, h: 0.7, fontSize: 34, bold: true, color: "17212B" });
  cover.addText("Analisi automatica dei questionari", { x: 0.6, y: 1.35, w: 8, h: 0.4, fontSize: 16, color: "64717F" });
  cover.addText(`${state.rows.length} partecipanti - ${state.questions.length} domande`, { x: 0.6, y: 2.1, w: 8, h: 0.4, fontSize: 14, color: "286F9D" });

  state.questions.forEach(question => {
    const slide = pptx.addSlide();
    slide.addText(question.title, { x: 0.45, y: 0.35, w: 12.2, h: 0.65, fontSize: 18, bold: true, color: "17212B", fit: "shrink" });
    slide.addText(typeLabel(question.type), { x: 0.45, y: 1.0, w: 3, h: 0.3, fontSize: 10, color: "286F9D", bold: true });
    slide.addText(getAutomaticComment(question), { x: 0.45, y: 1.35, w: 12.2, h: 0.65, fontSize: 12, color: "324150", fit: "shrink" });
    const rows = questionRowsForExport(question).slice(0, 12).map(row => [row.risposta, String(row.frequenza || row.valore || ""), row.percentuale || ""]);
    slide.addTable([["Risposta", "Frequenza", "%"], ...rows], {
      x: 0.45,
      y: 2.25,
      w: 12.1,
      h: 4.6,
      fontSize: 9,
      border: { type: "solid", color: "DCE5EB", pt: 0.5 },
      fill: "FFFFFF",
      color: "17212B"
    });
  });
  pptx.writeFile({ fileName: "SurveyLab-report.pptx" });
}

/** Exports chart images in PNG or SVG format. */
async function exportCharts(format) {
  if (!state.charts.size) {
    alert("Mostra i grafici prima di esportarli.");
    return;
  }
  for (const [id, chart] of state.charts) {
    const question = state.questions.find(item => item.id === id);
    const safeName = slug(question?.title || id).slice(0, 80);
    const url = format === "png"
      ? await getPngChartUrl(question, chart)
      : chart.getDataURL({ type: "svg", pixelRatio: 2, backgroundColor: "#ffffff" });
    downloadUrl(`SurveyLab-${safeName}.${format}`, url);
  }
}

/** Exports only one question as PNG, SVG, or PDF. */
async function exportQuestion(question, format) {
  const safeName = slug(question.title).slice(0, 80);
  if (format === "pdf") return exportQuestionPdf(question);
  if (question.type === "text") {
    alert("Le domande aperte non hanno un grafico. Puoi esportare la singola domanda in PDF.");
    return;
  }

  const chart = state.charts.get(question.id);
  const url = format === "png"
    ? await getPngChartUrl(question, chart)
    : await getSvgChartUrl(question, chart);
  downloadUrl(`SurveyLab-${safeName}.${format}`, url);
}

/** Exports a PDF containing a single question with chart, comment, and statistics. */
async function exportQuestionPdf(question) {
  const JsPDF = getPdfConstructor();
  if (!JsPDF) {
    alert("La libreria PDF non è disponibile. Ricarica la pagina e riprova.");
    return;
  }

  const doc = new JsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  await addQuestionToPdf(doc, question, null, false);
  doc.save(`SurveyLab-${slug(question.title).slice(0, 80)}.pdf`);
}

/** Returns the jsPDF constructor exposed by the local PDF bundle. */
function getPdfConstructor() {
  return window.jspdf?.jsPDF || window.jsPDF || null;
}

/** Adds the report cover page. */
function addPdfCover(doc) {
  doc.setFillColor(23, 33, 43);
  doc.rect(0, 0, 210, 297, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(34);
  doc.text("SurveyLab", 18, 92);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(18);
  doc.text("Analisi automatica dei questionari", 18, 108);
  doc.setFontSize(12);
  doc.text(`${formatNumber(state.rows.length)} partecipanti`, 18, 132);
  doc.text(`${formatNumber(state.questions.length)} domande analizzate`, 18, 140);
  if (state.fileName) doc.text(state.fileName, 18, 156, { maxWidth: 174 });
}

/** Adds a table of contents page. */
function addPdfIndex(doc, questions) {
  doc.addPage();
  let y = addPdfTitle(doc, "Indice", 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(50, 65, 80);
  questions.forEach((question, index) => {
    y = ensurePdfSpace(doc, y, 12);
    const lines = doc.splitTextToSize(`${index + 1}. ${question.title}`, 174);
    doc.text(lines, 18, y);
    y += lines.length * 5 + 3;
  });
}

/** Adds a summary page with headline statistics. */
function addPdfSummary(doc) {
  doc.addPage();
  let y = addPdfTitle(doc, "Dashboard", 18);
  const missing = state.questions.reduce((sum, question) => sum + question.missing, 0);
  const completeRows = state.rows.filter(row => state.questions.every(question => cleanText(row[question.title]))).length;
  const totalCells = state.rows.length * state.questions.length || 1;
  const rows = [
    ["Partecipanti", formatNumber(state.rows.length)],
    ["Domande analizzate", formatNumber(state.questions.length)],
    ["Risposte complete", `${Math.round((completeRows / (state.rows.length || 1)) * 100)}%`],
    ["Valori mancanti", `${formatNumber(missing)} (${Math.round((missing / totalCells) * 100)}%)`]
  ];
  y = addPdfKeyValueRows(doc, rows, y, 18);
}

/** Adds a complete question page, including chart when available. */
async function addQuestionToPdf(doc, question, number, addNewPage) {
  if (addNewPage) doc.addPage();
  let y = 18;
  const prefix = number ? `Domanda ${number}` : "Domanda";
  y = addPdfTitle(doc, `${prefix}: ${question.title}`, y, 16);
  y = addPdfParagraph(doc, typeLabel(question.type), 18, y, 174, 9, [40, 111, 157], true);
  y = addPdfParagraph(doc, getAutomaticComment(question), 18, y + 2, 174, 10, [50, 65, 80]);

  if (question.type !== "text" && window.echarts) {
    const imageUrl = await getPngChartUrl(question, state.charts.get(question.id));
    y = ensurePdfSpace(doc, y + 4, 96);
    doc.addImage(imageUrl, "PNG", 18, y, 174, 94);
    y += 104;
  }

  if (question.type === "text") {
    y = addPdfKeyValueRows(doc, [
      ["Numero risposte", formatNumber(question.textStats.count)],
      ["Lunghezza media", `${Math.round(question.textStats.averageLength)} caratteri`],
      ["Parole frequenti", question.textStats.words.slice(0, 12).map(item => item.word).join(", ") || "Nessuna"]
    ], y + 4, 18);
    const answers = question.filled.slice(0, 12).map((answer, index) => [`Risposta ${index + 1}`, answer]);
    addPdfKeyValueRows(doc, answers, y + 4, 18);
    return;
  }

  addPdfQuestionRows(doc, questionRowsForExport(question).slice(0, 18), y, 18);
}

/** Adds a section title and returns the next vertical position. */
function addPdfTitle(doc, text, y, size = 22) {
  doc.setTextColor(23, 33, 43);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(size);
  const lines = doc.splitTextToSize(text, 174);
  doc.text(lines, 18, y);
  return y + lines.length * (size * 0.42) + 8;
}

/** Adds wrapped paragraph text and returns the next vertical position. */
function addPdfParagraph(doc, text, x, y, width, size = 10, color = [23, 33, 43], bold = false) {
  doc.setTextColor(...color);
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(size);
  const lines = doc.splitTextToSize(String(text || ""), width);
  doc.text(lines, x, y);
  return y + lines.length * (size * 0.42) + 4;
}

/** Adds two-column rows to the PDF and returns the final vertical position. */
function addPdfKeyValueRows(doc, rows, y, x) {
  rows.forEach(([label, value]) => {
    y = ensurePdfSpace(doc, y, 12);
    doc.setDrawColor(220, 229, 235);
    doc.line(x, y - 5, 192, y - 5);
    doc.setTextColor(100, 113, 127);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(String(label), x, y);
    doc.setTextColor(23, 33, 43);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(String(value ?? ""), 112);
    doc.text(lines, x + 50, y);
    y += Math.max(9, lines.length * 5 + 3);
  });
  return y;
}

/** Adds exported statistics rows for a question. */
function addPdfQuestionRows(doc, rows, y, x) {
  const normalized = rows.map(row => [
    row.risposta || "",
    row.frequenza ?? row.valore ?? "",
    row.percentuale || ""
  ]);
  y = addPdfKeyValueRows(doc, [["Risultati principali", ""]], y, x) + 2;
  normalized.forEach(([label, value, percent]) => {
    y = ensurePdfSpace(doc, y, 12);
    const display = percent ? `${value} - ${percent}` : value;
    y = addPdfKeyValueRows(doc, [[label, display]], y, x);
  });
  return y;
}

/** Adds a new PDF page when the current one is running out of space. */
function ensurePdfSpace(doc, y, needed) {
  if (y + needed <= 282) return y;
  doc.addPage();
  return 18;
}

/** Renders a temporary chart and returns its ECharts instance. */
function renderStaticChart(question, element, renderer) {
  const chart = echarts.init(element, null, { renderer });
  chart.setOption(getChartOption(question));
  chart.resize();
  return chart;
}

/** Creates a standalone SVG data URL for one chart. */
async function getSvgChartUrl(question, sourceChart) {
  if (sourceChart) {
    return sourceChart.getDataURL({ type: "svg", pixelRatio: 2, backgroundColor: "#ffffff" });
  }

  const { chart, holder } = createTemporaryChart(question, "svg");
  await waitForChart(chart);
  const url = chart.getDataURL({ type: "svg", pixelRatio: 2, backgroundColor: "#ffffff" });
  chart.dispose();
  holder.remove();
  return url;
}

/** Creates a real PNG data URL by rendering a temporary canvas chart. */
function getPngChartUrl(question, sourceChart) {
  if (!question && sourceChart) return Promise.resolve(sourceChart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" }));

  const width = Math.max(960, sourceChart?.getWidth() || 960);
  const height = Math.max(620, sourceChart?.getHeight() || 620);
  const { chart: canvasChart, holder } = createTemporaryChart(question, "canvas", width, height);

  return waitForChart(canvasChart, 1000).then(() => {
    const url = canvasChart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" });
    canvasChart.dispose();
    holder.remove();
    return url;
  });
}

/** Creates an off-screen chart holder that browsers still render reliably. */
function createTemporaryChart(question, renderer, width = 960, height = 620) {
  const holder = document.createElement("div");
  holder.style.position = "fixed";
  holder.style.left = "0";
  holder.style.top = "0";
  holder.style.zIndex = "-1";
  holder.style.pointerEvents = "none";
  holder.style.width = `${width}px`;
  holder.style.height = `${height}px`;
  holder.style.background = "#ffffff";
  document.body.appendChild(holder);

  const chart = echarts.init(holder, null, { renderer, width, height });
  chart.setOption(getChartOption(question));
  chart.resize({ width, height });
  return { chart, holder };
}

/** Waits for ECharts to finish painting before reading the export image. */
function waitForChart(chart, fallbackMs = 700) {
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    };
    chart.on("finished", finish);
    setTimeout(finish, fallbackMs);
  });
}

/** Exports a standalone HTML report snapshot. */
function exportHtml() {
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>SurveyLab report</title><style>${getInlineCss()}</style></head><body>${document.querySelector(".app-main").outerHTML}</body></html>`;
  downloadText("SurveyLab-report.html", html, "text/html");
}

/** Converts question statistics to export rows. */
function questionRowsForExport(question) {
  if (question.type === "number") {
    const stats = question.numberStats;
    return [
      { domanda: question.title, risposta: "Media", valore: formatNumber(stats.mean) },
      { domanda: question.title, risposta: "Mediana", valore: formatNumber(stats.median) },
      { domanda: question.title, risposta: "Minimo", valore: formatNumber(stats.min) },
      { domanda: question.title, risposta: "Massimo", valore: formatNumber(stats.max) }
    ];
  }
  if (question.type === "text") {
    return question.textStats.words.map(item => ({ domanda: question.title, risposta: item.word, frequenza: item.count }));
  }
  const rows = question.type === "date"
    ? question.dateStats.map(item => ({ label: item.date, count: item.count, percent: (item.count / question.filled.length) * 100 }))
    : question.categories.items;
  return rows.map(item => ({ domanda: question.title, risposta: item.label || item.date, frequenza: item.count, percentuale: `${Math.round(item.percent || 0)}%` }));
}

/** Downloads a text blob. */
function downloadText(filename, content, mime) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  downloadUrl(filename, URL.createObjectURL(blob));
}

/** Downloads a browser data URL or blob URL. */
function downloadUrl(filename, url) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Converts raw rows back to CSV. */
function toCsv(rows, headers) {
  const escapeCell = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
  return [headers.map(escapeCell).join(","), ...rows.map(row => headers.map(header => escapeCell(row[header])).join(","))].join("\n");
}

/** Returns the human label for a detected type. */
function typeLabel(type) {
  return {
    text: "Testo libero",
    single: "Risposta singola",
    multiple: "Risposta multipla",
    likert: "Scala Likert",
    number: "Numeri",
    date: "Date"
  }[type] || type;
}

/** Formats numbers for Italian readers. */
function formatNumber(value) {
  return new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(value || 0);
}

/** Escapes HTML-sensitive characters. */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
}

/** Creates safe file names. */
function slug(value) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "grafico";
}

/** Reads the linked CSS when exporting HTML from a local file context. */
function getInlineCss() {
  return Array.from(document.styleSheets)
    .map(sheet => {
      try {
        return Array.from(sheet.cssRules).map(rule => rule.cssText).join("\n");
      } catch {
        return "";
      }
    })
    .join("\n");
}
