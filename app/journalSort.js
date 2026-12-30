import {figure, isDone, labels} from "./journal.js";

export const initialSort = {key:"date", direction:"descending"};
export const columns = [
  ["date","Date"], ["title","Tâche et plateau"], ["status","Statut"],
  ["qty","Pièces"], ["duration","Durée"], ["grams","Filament"], ["cost","Coût"]
];

export function nextSort(sort, key) {
  const ascending = key === sort.key ? sort.direction === "descending" : key === "title" || key === "status";
  return {key, direction:ascending ? "ascending" : "descending"};
}

const french = new Intl.Collator("fr", {numeric:true, sensitivity:"base"});
function value(row, key, settings) {
  switch (key) {
    case "date": return row.undated ? null : row.date;
    case "title": return row.title;
    case "status": return row.pending ? labels.unknown : labels[row.status];
    case "qty": return row.qty;
    case "grams": return row.g ?? row.estimatedG;
    case "duration": {
      const r = figure(row, settings);
      return isDone(r) ? r.elapsed : r.estimatedS ?? r.plannedS;
    }
    case "cost": {
      const r = figure(row, settings);
      return isDone(r) ? r.cost : r.forecastCost;
    }
  }
}

// Les valeurs manquantes restent à la fin, quel que soit le sens du tri.
// Les égalités conservent l'ordre des relevés, les plus récents d'abord.
function compare(a, b, sign) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return sign * (typeof a === "string" ? french.compare(a,b) : a - b);
}
export function sortJournal(rows, sort = initialSort, settings) {
  const sign = sort.direction === "ascending" ? 1 : -1;
  return rows.map(row => ({row, value:value(row,sort.key,settings)}))
    .sort((a,b) => compare(a.value,b.value,sign) ||
      (sort.key === "date" && a.value != null ? compare(a.row.time || null,b.row.time || null,sign) : 0))
    .map(item => item.row);
}
