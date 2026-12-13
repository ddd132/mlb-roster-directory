import { DIVISIONS, homeParkFor, leagueOptions, withHomePark } from "./league-schedule.js";
import { html } from "./view.js";

const factors = { runs: "得分", hr: "全壘打", hits: "安打" };
const keys = Object.keys(factors);
const templates = [
  ["中性球場", 100, 100, 100], ["投手天堂", 90, 92, 94],
  ["全壘打牆", 103, 115, 99], ["打者天堂", 118, 115, 112],
].map(([label, runs, hr, hits]) => ({ label, runs, hr, hits }));
const strategies = { rest: "輪休保護", leverage: "主力拚勝", bullpen: "牛棚車輪戰" };
const legacyStrategy = "依比賽情境";

export function strategySelect(current = "balanced", opening = false) {
  // Keep the legacy default on untouched saves without offering a fourth style.
  const legacy = current === "balanced" ? '<option value="balanced" selected hidden>' + legacyStrategy + '</option>' : "";
  const options = Object.entries(strategies).map(([key, label]) =>
    '<option value="' + key + '"' + (current === key ? " selected" : "") + '>' + label + '</option>').join("");
  return '<label>' + (opening ? "預設調度風格" : "牛棚策略") + '<select '
    + (opening ? 'name="strategy"' : 'id="league-bullpen"') + '>' + legacy + options + '</select></label>';
}

export const strategyHelp = '<p class="help">輪休保護：分散後援負荷。主力拚勝：關鍵時刻優先使用勝利組。'
  + '<br><strong>牛棚車輪戰</strong>：早換先發（約 4 局／兩輪打線），第 5 局起由牛棚接力並自動輪調預備名單新鮮後援</p>';
const divisions = Object.fromEntries(DIVISIONS.map(key => [key, (key.startsWith("AL") ? "美聯" : "國聯")
  + ({ East: "東區", Central: "中區", West: "西區" })[key.split(" ")[1]]]));
const same = (a, b) => keys.every(key => a[key] === b[key]);
const strategyOf = save => save.configs?.[0]?.strategy ?? save.expansion.draftStrategy ?? "balanced";
const format = n => Number(n.toFixed(3));

export function settingsSummary(save, running = false) {
  const park = homeParkFor(save.expansion, save.name);
  const label = templates.find(row => same(row, park))?.label ?? park.name;
  return '<div class="basic-summary"><span>' + divisions[save.expansion.division] + ' · ' + html(label)
    + ' (' + keys.map(key => format(park[key])).join("/") + ') · ' + (strategies[strategyOf(save)] ?? legacyStrategy) + '</span>'
    + '<button type="button" class="btn btn-small" data-action="basic-settings" aria-haspopup="dialog"'
    + (running ? ' disabled' : '') + '>⚙️ 基礎設定</button></div>';
}

export function applySettings(save, values, factors) {
  const { name, parkName, strategy, division, schedule, pace } = values;
  const old = save.expansion;
  const locked = save.played?.length > 0;
  const options = leagueOptions({ ...old, division, schedule, pace });
  const park = locked ? homeParkFor(old, save.name) : factors;
  const homePark = { name: parkName.trim() || name + "主場", runs: park.runs, hr: park.hr, hits: park.hits };
  const expansion = { ...old, homePark, homePF: park.runs, pace: options.pace };
  if (!locked) {
    expansion.division = options.division;
    if (!save.arena) expansion.schedule = options.schedule;
  }
  const configs = [...(save.configs ?? [])];
  if (configs.length) configs[0] = { ...configs[0], strategy };
  else expansion.draftStrategy = strategy;
  return { ...save, name, expansion, configs };
}

export function settingsPanel(source, parks) {
  const save = withHomePark(source);
  const { homePark, division, schedule, pace } = save.expansion;
  const locked = save.played?.length > 0 ? " disabled" : "";
  const select = (label, key, items, selected, disabled = "") =>
    '<label>' + label + '<select name="' + key + '"' + disabled + '>' + Object.entries(items).map(([value, text]) =>
      '<option value="' + html(value) + '"' + (selected === value ? " selected" : "") + '>' + html(text) + '</option>').join("") + '</select></label>';
  const markup = `<form id="basic-form" class="stack">
    ${locked ? '<p class="status-note">所屬分區、賽程結構與主場係數開季後已鎖定，以維持球季數據一致性</p>' : ""}
    <fieldset><legend>球隊身分</legend><div class="form-grid">
      <label>球隊名稱<input name="name" maxlength="24" required value="${html(save.name)}"></label>
      <label>主場名稱<input name="parkName" maxlength="64" value="${html(homePark.name === save.name + "主場" ? "" : homePark.name)}"></label>
      ${select("所屬分區", "division", divisions, division, locked)}
    </div></fieldset>
    <fieldset${locked}><legend>主場特性 · Park Factor</legend>
      <div class="buttons">${templates.map((row, i) => '<button class="btn btn-small" type="button" data-preset="' + i + '">' + row.label + (i ? "" : "（預設）") + '</button>').join("")}</div>
      ${select("套用真實 MLB 球場", "mlbPark", { "": "選擇球場係數", ...Object.fromEntries(Object.entries(parks).map(([id, p]) => [id, p.name])) }, "")}
      ${keys.map(key => `<label class="pf-row">${factors[key]}<input type="range" name="${key}" min="85" max="125" step="1"><output data-pf="${key}"></output></label>`).join("")}
      <p class="meta" aria-live="polite" id="pf-note"></p>
      <button type="button" class="btn btn-small" data-preset="0">恢復預設（中性球場 100/100/100）</button>
    </fieldset>
    <fieldset><legend>球季與調度預設</legend><div class="form-grid">
      ${select("賽程結構", "schedule", save.arena ? { balanced: "擂台固定賽程" } : { balanced: "均衡賽程", division: "分區優先" }, schedule, save.arena ? " disabled" : locked)}
      ${select("模擬節奏", "pace", { week: "每週", series: "每個系列賽", one: save.arena ? "每天" : "每場" }, pace)}
      ${strategySelect(strategyOf(save), true)}
    </div>${strategyHelp}</fieldset>
    <button class="btn btn-primary" type="submit">套用設定</button></form>`;
  return { markup, bind(form, submit) {
    const fields = form.elements;
    const chosen = { ...homePark };
    function display() {
      fields.parkName.placeholder = (fields.name.value.trim() || "我的球隊") + "主場";
      for (const key of keys) {
        fields[key].value = chosen[key];
        form.querySelector('[data-pf="' + key + '"]').textContent = format(chosen[key]);
      }
      for (const button of form.querySelectorAll(".buttons [data-preset]"))
        button.setAttribute("aria-pressed", same(chosen, templates[button.dataset.preset]));
      form.querySelector("#pf-note").textContent = "主場環境 · " + keys.map(key =>
        factors[key] + " " + (chosen[key] > 100 ? "+" : "") + format(chosen[key] - 100) + "%").join("、")
        + (keys.some(k => chosen[k] < 85 || chosen[k] > 125 || !Number.isInteger(chosen[k]))
          ? "。保留原始係數，手動調整該項時限 85–125 整數。" : "");
    }
    form.onclick = ({ target }) => {
      if (locked || !target.hasAttribute("data-preset")) return;
      fields.mlbPark.value = "";
      Object.assign(chosen, templates[target.dataset.preset]);
      display();
    };
    fields.mlbPark.onchange = () => {
      if (locked || !fields.mlbPark.value) return;
      Object.assign(chosen, parks[fields.mlbPark.value]);
      display();
    };
    form.oninput = ({ target }) => {
      if (!locked && keys.includes(target.name)) {
        chosen[target.name] = target.valueAsNumber;
        fields.mlbPark.value = "";
      }
      fields.name.setCustomValidity(fields.name.value.trim() ? "" : "請輸入球隊名稱");
      display();
    };
    form.onsubmit = event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      values.name = values.name.trim();
      if (values.name) submit(applySettings(save, values, chosen));
    };
    display();
  } };
}
