import { attempts, figure, isDone } from "./journal.js";
import { priceJournalRows } from "./stockPrices.js";

// Dates are civil days in the workshop. UTC arithmetic here avoids shifting a
// printed date when the collection is opened in another time zone.
const DAY = 86400000;
const paris = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
const hourParis = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" });
export const parisDate = (time = new Date()) => paris.format(time);
export const validDate = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
export const known = value => Number.isFinite(value) && value >= 0;
const dateOnly = timestamp => new Date(timestamp).toISOString().slice(0, 10);
export const offsetDate = (day, distance) => dateOnly(Date.parse(day) + distance * DAY);
const monday = day => offsetDate(day, -(new Date(day).getUTCDay() + 6) % 7);
const midnight = day => Date.parse(day) - Number(hourParis.format(new Date(day))) * 3600000;
const countBy = (list, test) => list.reduce((n, item) => n + Number(test(item)), 0);

export function sumField(jobs, key) {
  let total = 0, count = 0;
  for (const job of jobs) {
    if (!known(job[key])) continue;
    total += job[key];
    count++;
  }
  return { total: count ? total : null, count };
}

export function production(db, today = parisDate()) {
  const since = validDate(db.settings?.since) && db.settings.since <= today ? db.settings.since : null;
  const jobs = priceJournalRows(db,attempts(db)).filter(job =>
    isDone(job) && validDate(job.date) && job.date <= today && (!since || job.date >= since)
  ).map(job => {
    const r = figure(job, db.settings);
    // Keep measurements and estimates separate. Only a completed success
    // without a measurement can use the estimated mass selected by figure().
    return {
      ...r,
      knownGrams: r.projectedMaterial ? r.estimatedG : r.g,
      knownCost: r.cost ?? r.subtotal,
      costEstimated: r.costEstimated || (r.projectedMaterial && known(r.filamentCost)) ||
        (known(r.estimatedKwh) && known(r.energyCost)),
    };
  });
  const models = new Map(db.models.map(m => [m.id, m]));
  const totals = new Map();
  const byDay = new Map();
  const pairs = [];
  let pieces = 0, unknownQuantities = 0;
  for (const job of jobs) {
    if (!byDay.has(job.date)) byDay.set(job.date, []);
    byDay.get(job.date).push(job);
    let qty = 0;
    if (job.status === "success") {
      if (Number.isSafeInteger(job.qty) && job.qty > 0) qty = job.qty;
      else unknownQuantities++;
      pieces += qty;
      if (known(job.s) && known(job.estimatedS) && job.estimatedS > 0) pairs.push(job);
    }
    const model = models.get(job.modelId);
    const group = model ? job.modelId : "external:" + job.title;
    const entry = totals.get(group) || {
      id: group, name: model?.name || job.title || "Sans titre", pieces: 0, cost: 0, priced: 0, count: 0,
    };
    entry.count++;
    entry.pieces += qty;
    if (known(job.cost)) {
      entry.cost += job.cost;
      entry.priced++;
    }
    totals.set(group, entry);
  }

  const seconds = sumField(jobs, "s");
  const elapsed = sumField(jobs, "elapsed");
  const displayed = sumField(jobs.filter(j => j.durationKind === "displayed"), "displayedS");
  const observedTime = sumField(jobs, "retainedObservedS");
  const incompleteTime = countBy(jobs, j => j.autoSeq != null && j.partial && j.elapsed == null);
  const grams = sumField(jobs, "knownGrams");
  const measuredGrams = sumField(jobs, "g");
  const estimatedGrams = sumField(jobs.filter(j => j.projectedMaterial), "estimatedG");
  const energy = sumField(jobs, "kwh");
  const projected = sumField(jobs.filter(j => !known(j.kwh)), "estimatedKwh");
  const cost = sumField(jobs, "knownCost");
  const completeCosts = sumField(jobs, "cost");
  const success = countBy(jobs, job => job.status === "success");
  const failed = countBy(jobs, job => job.status === "failed");
  const cancelled = jobs.length - success - failed;
  const capacity = since ? (midnight(offsetDate(today, 1)) - midnight(since)) / 1000 : null;
  const ranked = [...totals.values()];
  return {
    today, since, models, jobs, byDay, success, failed, cancelled,
    pieces: unknownQuantities && !pieces ? null : pieces, unknownQuantities, quantities: success - unknownQuantities,
    seconds, displayed, observedTime, incompleteTime, elapsed, grams, measuredGrams, estimatedGrams, energy, projected, cost, completeCosts, pairs, capacity,
    estimated: sumField(pairs, "estimatedS").total,
    observed: sumField(pairs, "s").total,
    average: completeCosts.count ? completeCosts.total / completeCosts.count : null,
    rate: jobs.length ? success / jobs.length * 100 : null,
    utilization: capacity && elapsed.count ? elapsed.total / capacity * 100 : null,
    mostPrinted: ranked.filter(r => r.pieces).sort((a, b) => b.pieces - a.pieces || a.name.localeCompare(b.name, "fr")),
    mostCostly: ranked.filter(r => r.priced).sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name, "fr")),
  };
}

export const periods = {
  day: { label: "Jour", steps: 14 },
  week: { label: "Semaine", steps: 12 },
  month: { label: "Mois", steps: 12 },
  year: { label: "Année", steps: 8 },
};

function bucketStart(date, unit, step = 0) {
  if (unit === "day") return offsetDate(date, step);
  if (unit === "week") return offsetDate(monday(date), step * 7);
  const [year, month] = date.split("-").map(Number);
  return unit === "month" ? dateOnly(Date.UTC(year, month - 1 + step, 1)) : dateOnly(Date.UTC(year + step, 0, 1));
}

export function chartWindow(history, unit, page, metric) {
  const { jobs, today } = history;
  const n = periods[unit].steps;
  const begin = bucketStart(today, unit, 1 - n * (page + 1));
  const end = offsetDate(bucketStart(begin, unit, n), -1);
  const buckets = Array.from({ length: n }, (_, index) => ({
    start: bucketStart(begin, unit, index),
    end: offsetDate(bucketStart(begin, unit, index + 1), -1),
    jobs: [],
  }));
  const index = new Map(buckets.map(b => [b.start, b]));
  for (const job of jobs) {
    if (job.date < begin || job.date > end) continue;
    index.get(bucketStart(job.date, unit))?.jobs.push(job);
  }
  for (const bucket of buckets) {
    const nJobs = bucket.jobs.length;
    const { total, count } = metric === "jobs" ? { total: nJobs, count: nJobs }
      : sumField(bucket.jobs, metric === "cost" ? "knownCost" : metric);
    bucket.value = nJobs > 0 ? total : 0;
    bucket.count = count;
    bucket.partial = count < nJobs || (metric === "cost" && bucket.jobs.some(j => !known(j.cost)));
    if (bucket.end > today) bucket.end = today;
  }
  return { begin, end: end > today ? today : end, buckets, previous: jobs.some(j => j.date < begin) };
}

export function calendar(today, year) {
  const last = year ? Math.min(Date.parse(year + "-12-31"), Date.parse(today)) : Date.parse(today);
  const end = dateOnly(last);
  const start = year ? year + "-01-01" : offsetDate(end, -364);
  let mondayOfWeek = monday(start);
  const weeks = [];
  while (mondayOfWeek <= end) {
    const week = Array.from({ length: 7 }, (_, index) => {
      const d = offsetDate(mondayOfWeek, index);
      return d >= start && d <= end ? d : null;
    });
    weeks.push(week);
    mondayOfWeek = offsetDate(mondayOfWeek, 7);
  }
  return weeks;
}
