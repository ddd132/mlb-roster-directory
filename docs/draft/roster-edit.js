import { MAX_ROSTER_NAME_LENGTH } from "./arena.js";
import { leagueLineup, makeSeed, matchesPlayer, newSave, validateLineup } from "./draft.js";
import { canField } from "./fielding.js";
import { leagueOptions } from "./league-schedule.js";
import { canStart } from "./pitching-roles.js";
import { draftStatsButton, html, labelFor } from "./view.js";

// A continued draft may have changed snapshots between rounds. Keep the original
// club for retained picks, but only offer replacements from the locked draft pool.
export function rosterRules(card, pool, original) {
  const eligible = new Map(pool.teams.flatMap(team => team.players.map(id => [id, team.id])));
  for (const id of original?.rosters[1] ?? []) eligible.delete(id);
  const clubs = new Map(eligible);
  card.ids.forEach((id, i) => clubs.set(id, original?.draftClubs?.[i] ?? pool.players[id]?.team));
  for (const round of original?.rounds ?? []) for (const id of round.player) clubs.set(id, round.team);
  const counts = ids => {
    const result = new Map(pool.teams.map(team => [team.id, 0]));
    for (const id of ids) {
      const team = clubs.get(id);
      if (result.has(team)) result.set(team, result.get(team) + 1);
    }
    return result;
  };
  const valid = ids => ids.length === 40 && new Set(ids).size === 40 && pool.teams.length === 30
    && ids.every(id => pool.players[id] && (eligible.has(id) || card.ids.includes(id)) && pool.teams.some(t => t.id === clubs.get(id)))
    && [...counts(ids).values()].every(n => n === 1 || n === 2);
  function candidates(ids, out) {
    const totals = counts(ids), from = clubs.get(out);
    // Also allow older imported cards with missing/overfull clubs to be repaired.
    return [...eligible.keys()].filter(id => !ids.includes(id) && pool.players[id] &&
      (clubs.get(id) === from || ((totals.get(from) ?? 2) > 1 && totals.get(clubs.get(id)) < 2)));
  }
  return { clubs, counts, candidates, valid };
}

export function editedSeason(card, pool, original, ids, name) {
  const rules = rosterRules(card, pool, original);
  if (!rules.valid(ids)) throw new Error("請確認 40 人不重複，且每支 MLB 球隊都有 1～2 人。");
  const added = ids.filter(id => !card.ids.includes(id));
  if (!added.length) throw new Error("請先更換球員。");
  name = name.trim();
  if (!name || name.length > MAX_ROSTER_NAME_LENGTH || name === card.name) throw new Error("請為調整後的陣容取一個新名稱。");
  const replacements = new Map();
  for (const [i, id] of card.ids.entries()) {
    if (!ids.includes(id)) replacements.set(id, added.includes(ids[i]) ? ids[i] : null);
  }
  const next = id => replacements.has(id) ? replacements.get(id) : id;
  const config = structuredClone(card.config);
  const players = ids.map(id => pool.players[id]);
  const arm = id => pool.players[id]?.roles.includes("pitching");
  const opening = config.openingRoster;
  if (opening) {
    opening.pitchers = opening.pitchers.map(next);
    opening.hitters = opening.hitters.map(next);
    if (!opening.pitchers.every(arm) || !opening.pitchers.some(id => canStart(pool.players[id]))
        || !opening.hitters.every(id => pool.players[id]?.roles.includes("hitting"))) delete config.openingRoster;
  }
  for (const order of [config.lineup, ...Object.values(config.platoon ?? {})]) {
    for (const slot of order) slot.id = next(slot.id);
  }
  config.rotation = config.rotation.map(next);
  config.closer = next(config.closer);
  if (config.priority != null) config.priority = next(config.priority);
  if (config.pitcherCallups) config.pitcherCallups = config.pitcherCallups.map(next).filter(arm);
  const adjusted = leagueLineup(players, config);
  const bench = new Set([...config.bench.map(next), ...ids]);
  adjusted.bench = [...bench].filter(id => ids.includes(id) && !adjusted.lineup.some(slot => slot.id === id));
  validateLineup(adjusted, ids, pool);
  for (const lineup of Object.values(adjusted.platoon ?? {})) validateLineup({ ...adjusted, lineup }, ids, pool);

  const game = newSave(pool, name, makeSeed(), card.year, original?.aiName);
  game.phase = "lineup";
  game.rosters[0] = [...ids];
  game.draftClubs = ids.map(id => rules.clubs.get(id));
  game.configs = [adjusted];
  if (original && !original.expansion) {
    game.rosters[1] = [...original.rosters[1]];
    game.configs.push(structuredClone(original.configs[1]));
  } else {
    game.expansion = structuredClone(original?.expansion ?? leagueOptions({ ownership: "parallel" }));
    const park = game.expansion.homePark;
    if (park?.name === card.name + "主場") park.name = name + "主場";
    if (original?.arena) game.arena = structuredClone(original.arena);
  }
  return game;
}

export function bindRosterEdit(root, card, pool, original, commit) {
  const rules = rosterRules(card, pool, original);
  const teams = new Map(pool.teams.map(t => [t.id, t.shortNameZh]));
  const stack = [[...card.ids]];
  let selected = null;
  const suffix = " 微調版";
  const proposed = card.name.slice(0, MAX_ROSTER_NAME_LENGTH - suffix.length).replace(/[\uD800-\uDBFF]$/, "") + suffix;
  const teamOf = id => teams.get(rules.clubs.get(id)) ?? "未登錄";
  const describe = id => html(teamOf(id)) + " · " + labelFor(pool, id);
  const role = p => p.roles.includes("pitching") ? (canStart(p) ? "SP" : "RP") : p.position;
  const control = (text, action, disabled = false) => '<button type="button" class="btn btn-small" data-edit="' + action + '"'
    + (disabled ? " disabled" : "") + '>' + text + '</button>';
  function render() {
    const ids = stack.at(-1), counts = rules.counts(ids);
    const outgoing = card.ids.filter(id => !ids.includes(id));
    const incoming = ids.filter(id => !card.ids.includes(id));
    const choices = selected == null ? ids : rules.candidates(ids, selected);
    const clubs = new Set(choices.map(id => rules.clubs.get(id)));
    const issues = [...counts].filter(([, n]) => n < 1 || n > 2).map(([id, n]) => html(teams.get(id)) + " " + n + " 人");
    if (ids.some(id => !teams.has(rules.clubs.get(id)))) issues.push("請換下未登錄球員");
    const name = root.querySelector('[name="version"]')?.value ?? proposed;
    root.innerHTML = '<div class="stack">' + (selected == null
      ? '<p class="help">點選要換下的球員。可連續換人，每隊保留 1～2 人。另存後會進入新球季的開季陣容，原存檔與戰績不變。</p>'
        + (issues.length ? '<p class="status-note">請調整球隊人數：' + issues.join("、") + '</p>' : "")
      : '<div class="buttons">' + control("返回名單", "back") + '<strong>換下 ' + describe(selected) + '</strong></div>'
        + '<p class="help">' + (counts.get(rules.clubs.get(selected)) === 1 ? "原隊只剩 1 人，請從同隊補進。" : "只列出符合球隊名額的選秀球員。") + '</p>')
      + '<div' + (selected != null || !stack[1] ? ' hidden' : '') + '><div class="stack"><div class="buttons">'
      + control("復原上一步", "undo") + '<strong>已更換 ' + outgoing.length + ' 人</strong></div>'
      + (outgoing.length ? '<div class="meta">換出 · ' + outgoing.map(describe).join("、") + '<br>換入 · ' + incoming.map(describe).join("、") + '</div>' : "")
      + '<label>新陣容名稱<input name="version" maxlength="' + MAX_ROSTER_NAME_LENGTH + '" value="' + html(name) + '"></label>'
      + '<button class="btn btn-primary" type="button" data-edit="save"' + (!outgoing.length || !rules.valid(ids) ? " disabled" : "")
      + '>另存新陣容</button><div role="alert"></div></div></div>'
      + '<label>搜尋球員<input type="search" placeholder="姓名或別名"></label>'
      + '<div class="form-grid"><select aria-label="篩選球隊"><option value="">全部球隊</option>'
      + [...clubs].map(id => '<option value="' + id + '">' + html(teams.get(id) ?? "未登錄") + '（' + (counts.get(id) ?? 0) + ' 人）</option>').join("")
      + '</select><select aria-label="篩選守位"><option value="">全部守位</option>'
      + ["SP","RP","C","1B","2B","3B","SS","LF","CF","RF","DH"].map(pos => '<option>' + pos + '</option>').join("")
      + '</select></div></div><p role="status" class="meta"></p><ul class="draft-candidate-list"></ul>';
    const [team, position] = root.querySelectorAll("select"), search = root.querySelector('[type="search"]');
    const list = root.querySelector("ul");
    function filter(limit = 40) {
      const results = choices.filter(id => {
        const p = pool.players[id], pos = position.value;
        return (!team.value || String(rules.clubs.get(id)) === team.value) && matchesPlayer(p, search.value)
          && (!pos || (["SP","RP"].includes(pos) ? role(p) === pos : canField(p, pos)));
      });
      root.querySelector('[role="status"]').textContent = results.length ? (selected == null ? "名單" : "可換入") + " · " + results.length + " 人" : "找不到符合條件的球員";
      list.innerHTML = results.slice(0, limit).map(id => {
        const p = pool.players[id];
        return '<li><button type="button" class="btn draft-candidate" data-edit="' + id + '"><small>' + html(role(p))
          + '</small><b>' + labelFor(pool, id) + '<br><small class="meta">' + html(teamOf(id)) + " · " + (counts.get(rules.clubs.get(id)) ?? 0)
          + ' 人' + (incoming.includes(id) ? " · 新加入" : "") + '</small></b><span>' + (selected == null ? "換下" : "換入")
          + '</span></button>' + draftStatsButton(p) + '</li>';
      }).join("") + (results.length > limit ? '<li>' + control("顯示更多", "more") + '</li>' : "");
      const more = list.querySelector('[data-edit="more"]');
      if (more) more.onclick = () => filter(limit + 40);
    }
    search.oninput = team.onchange = position.onchange = () => filter();
    filter();
    root.closest("dialog").scrollTop = 0;
  }
  root.onclick = async event => {
    const button = event.target.closest("[data-edit]");
    if (!button || button.disabled || button.dataset.edit === "more") return;
    const action = button.dataset.edit;
    if (action === "save") {
      try {
        const game = editedSeason(card, pool, original, stack.at(-1), root.querySelector('[name="version"]').value);
        button.disabled = true;
        await commit(game);
      } catch (error) {
        button.disabled = false;
        root.querySelector('[role="alert"]').textContent = error.message;
      }
      return;
    }
    if (action === "undo") stack.pop();
    else if (action === "back") selected = null;
    else if (selected == null) selected = Number(action);
    else {
      stack.push(stack.at(-1).map(id => id === selected ? Number(action) : id));
      selected = null;
    }
    render();
  };
  render();
}
