// Presentation only: all values are read from the saved game and its existing box score.
import { BAT_KEYS, PITCH_KEYS, fieldTotals, innings, rates } from "./box-score.js";
import { button, decimal, halfName, html, labelFor, table } from "./view.js";
import { OUTCOMES } from "./game.js";

const battingRates = ["AVG", "OBP", "SLG", "OPS"];
const pitchingRates = ["ERA", "WHIP", "RA9"];
const battingColumns = [...BAT_KEYS.slice(0, 4), ...battingRates, ...BAT_KEYS.slice(4)];
const pitchingColumns = ["G", "GS", "IP", ...pitchingRates, ...PITCH_KEYS.slice(2).filter(key => key !== "O")];
const battingValue = bat => bat.RBI * 1.7 + bat.HR * 1.6 + bat.H + bat.BB + bat.SB * .6;

function playerOfGame(game) {
  const value = id => {
    const { bat, pitch } = game.box[id];
    return Math.max(battingValue(bat), pitch.O * .26 + pitch.SO * .21 - pitch.R * 1.38);
  };
  return game.teams.flatMap(team => team.hitters.concat(team.pitching.map(row => row.id)))
    .reduce((best, id) => best == null || value(id) > value(best) ? id : best, null);
}

export function positionBadge(position) {
  const kind = ["1B", "2B", "3B", "SS", "IF", "INF"].includes(position) ? "infield"
    : ["LF", "CF", "RF", "OF"].includes(position) ? "outfield" : "battery";
  return '<span class="position-tag position-' + kind + '">' + html(position) + '</span>';
}

export function reportBoard(game, names) {
  const count = Math.max(9, game.inning);
  const headers = Array.from({ length: count }, (_, i) => i + 1);
  const winner = game.score[0] > game.score[1] ? 0 : 1;
  const summary = game.teams.map(team => ({
    hits: team.hitters.reduce((sum, id) => sum + (game.box[id]?.bat?.H ?? 0), 0),
    errors: team.appearances.reduce((sum, row) => sum + fieldTotals(game.box[row.id]?.field ?? {}).E, 0),
  }));
  const row = side => '<tr><th scope="row" title="' + html(names[side]) + '"><span>' + html(names[side]) + '</span></th>'
    + headers.map((_, i) => '<td>' + html(game.lines[side][i] ?? (i < game.inning ? "×" : "—")) + '</td>').join("")
    + '<td class="report-total">' + html(game.score[side]) + '</td><td>' + summary[side].hits + '</td><td>' + (game.fieldStatsAvailable === false ? '—' : summary[side].errors) + '</td></tr>';
  return '<section class="broadcast-board" aria-label="終場計分板"><div class="broadcast-score">'
    + '<div class="broadcast-team"><h3>' + html(names[0]) + '</h3><span class="result-tag ' + (winner === 0 ? "is-winner" : "") + '">'
    + (winner === 0 ? "勝" : "敗") + (game.home == null ? "" : ' · ' + (game.home === 0 ? "主場" : "客場")) + '</span></div>'
    + '<div class="broadcast-final"><small>FINAL</small><strong>' + html(game.score[0]) + '<span>–</span>' + html(game.score[1]) + '</strong></div>'
    + '<div class="broadcast-team"><h3>' + html(names[1]) + '</h3><span class="result-tag ' + (winner === 1 ? "is-winner" : "") + '">'
    + (winner === 1 ? "勝" : "敗") + (game.home == null ? "" : ' · ' + (game.home === 1 ? "主場" : "客場")) + '</span></div></div>'
    + '<div class="broadcast-lines" tabindex="0" role="region" aria-label="逐局比分"><table'
    + (count > 9 ? ' style="min-width:' + (count + 3) * 25 + 'px"' : "") + '>'
    + '<thead><tr><th scope="col">球隊</th>' + headers.map(n => '<th scope="col">' + n + '</th>').join("")
    + '<th scope="col">R</th><th scope="col">H</th><th scope="col">E</th></tr></thead>'
    + '<tbody>' + (game.home == null ? [0, 1] : [1 - game.home, game.home]).map(row).join("") + '</tbody></table></div></section>';
}

export function reportTabs(selected = "key") {
  return '<div class="segmented report-tabs" role="tablist" aria-label="單場戰報分頁">'
    + [["key", "關鍵戰況"], ["lineups", "先發打線"], ["pitchers", "投手數據"]].map(([key, title]) =>
      '<button type="button" role="tab" id="report-tab-' + key + '" data-action="report-tab" data-tab="' + key
      + '" aria-controls="report-panel-' + key + '" aria-selected="' + (key === selected)
      + '" tabindex="' + (key === selected ? 0 : -1) + '">' + title + '</button>').join("") + '</div>';
}

export function reportPanel(key, content, selected = "key") {
  return '<section class="report-panel stack" role="tabpanel" id="report-panel-' + key
    + '" aria-labelledby="report-tab-' + key + '"' + (key === selected ? "" : " hidden") + '>' + content + '</section>';
}

export function reportFocus(game, pool) {
  const winner = game.score[0] > game.score[1] ? 0 : 1;
  const scored = game.events.filter(event => event.scored?.length);
  const play = scored.find(event => event.side === winner && event.before.score[winner] <= game.score[1 - winner]
    && event.after.score[winner] > game.score[1 - winner])
    ?? scored.find(event => event.outcome === "HR") ?? scored[0];
  if (!play) return "";
  return '<aside class="game-focus"><span aria-hidden="true">✦</span><p><b>本場焦點</b> · '
    + halfName(play.before, game.home) + " " + labelFor(pool, play.batter ?? play.runner)
    + " " + html(OUTCOMES[play.outcome] ?? play.outcome) + " · " + play.after.score.join("–") + '</p></aside>';
}

export function reportLineups(game, pool, names, selected = 0) {
  const best = game.teams.flatMap(team => team.hitters).reduce((id, next) =>
    id == null || battingValue(game.box[next].bat) > battingValue(game.box[id].bat) ? next : id, null);
  const tag = (text, type = "") => '<span class="performance-tag ' + type + '">' + html(text) + '</span>';
  const line = (id, position, order) => {
    const bat = game.box[id]?.bat;
    if (!bat) return "";
    return '<li class="report-batter' + (id === best && battingValue(bat) > 0 ? " is-highlight" : "") + '">'
      + '<span class="batting-order">' + order + '</span>' + positionBadge(position)
      + '<strong>' + labelFor(pool, id) + '</strong><div class="performance-tags">'
      + tag(bat.AB == null ? "—" : bat.H + "–" + bat.AB) + (bat.HR ? tag((bat.HR > 1 ? bat.HR + " " : "") + "HR", "tag-clay") : "")
      + (bat.RBI ? tag(bat.RBI + " RBI") : "") + (bat.SB ? tag(bat.SB + " SB", "tag-grass") : "") + '</div></li>';
  };
  return '<div class="report-team-switch" role="group" aria-label="查看打線球隊">'
    + names.map((name, side) => button(html(name), "report-team", {
      cls: "btn-small", data: 'data-side="' + side + '" aria-pressed="' + (side === selected) + '"',
    })).join("") + '</div>'
    + game.teams.map((team, side) => {
      const starters = new Set(team.starting.map(row => row.id));
      const substitutes = team.hitters.filter(id => !starters.has(id));
      return '<section data-report-team="' + side + '"' + (side === selected ? "" : " hidden") + '><h3 class="section-heading">'
        + html(names[side]) + '</h3><ol class="report-batters">'
        + team.starting.map((row, index) => line(row.id, row.position, index + 1 + "棒")).join("") + '</ol>'
        + (substitutes.length ? '<h4 class="section-heading">替補上場</h4><ul class="report-batters">'
          + substitutes.map(id => line(id, "替補", "—")).join("") + '</ul>' : "")
        + '<details class="subpanel"><summary>完整打擊成績</summary>'
        + table(["打者", ...battingColumns], team.hitters.map(id => {
          const line = rates(game.box[id].bat, "bat");
          return [labelFor(pool, id), ...battingColumns.map(key => battingRates.includes(key)
            ? decimal(Number.isFinite(line[key]) ? line[key] : null) : html(line[key] ?? "—"))];
        }), names[side] + "單場打擊成績") + '</details></section>';
    }).join("");
}

export function reportPitchers(game, pool, names) {
  const mvp = game.league ? playerOfGame(game) : null;
  const honor = mvp == null ? "" : '<aside class="game-focus"><span aria-hidden="true">✦</span><p><b>單場 MVP</b> · '
    + labelFor(pool, mvp) + '</p></aside>';
  return honor + game.teams.map((team, side) => '<section class="panel" aria-label="' + html(team.name) + '投手群"><h3>' + html(names[side]) + '</h3>'
    + '<div class="report-arms">' + team.pitching.map(({ id }, index) => {
      const stat = game.box[id].pitch;
      const record = ["W", "L", "HLD", "SV", "BS"].filter(key => stat[key]).join(" / ");
      return '<article class="report-arm' + (id === mvp ? " is-highlight" : "") + '"><div><strong>' + labelFor(pool, id) + '</strong><small>'
        + (index ? "後援" : "先發") + (record ? " · " + record : "") + '</small></div>'
        + '<dl>' + [["IP", innings(stat.O)], ["H", stat.H], ["R", stat.R], ["ER", stat.ER], ["BB", stat.BB], ["SO", stat.SO], ["P", stat.P]]
          .map(([key, number]) => '<div><dt>' + key + '</dt><dd>' + html(number ?? "—") + '</dd></div>').join("") + '</dl></article>';
    }).join("") + '</div><details class="subpanel"><summary>完整投球成績</summary>'
    + table(["投手", ...pitchingColumns], team.pitching.map(({ id }) => {
      const line = rates(game.box[id].pitch, "pitch");
      return [labelFor(pool, id), ...pitchingColumns.map(key => pitchingRates.includes(key)
        ? (Number.isFinite(line[key]) ? line[key].toFixed(2) : "—") : html(line[key] ?? "—"))];
    }), names[side] + "單場投球成績") + '</details></section>').join("");
}
