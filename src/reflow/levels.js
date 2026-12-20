/*
 * Reflow's levels. Each is one pattern read in grid order: # a menu tile,
 * = a double-width tile, . an empty cell. The last tile is where you start.
 * Found with experiments/reflow/search.js; test/reflow.test.js proves each
 * one can't be climbed in a single layout. UMD.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ReflowLevels = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Real tiles from the Fantasia menu, dealt to the cells in order.
  var TILES = [
    "btn-flappy", "btn-starcatcher", "btn-gloom", "btn-arrow", "btn-cosmicdash",
    "btn-slopeman", "btn-hollowmoon", "btn-aurorabarrage", "btn-nightshift",
    "btn-ceasedesist", "btn-chibicrawl", "btn-paperairplane", "btn-gloom3d",
    "btn-hallwaycombat", "btn-hourglasssmash",
  ];

  function level(name, pattern, hint, offset) {
    var n = offset || 0;
    var cells = pattern.split("").map(function (c) {
      if (c === ".") return null;
      return { id: TILES[n++ % TILES.length], w: c === "=" ? 2 : 1 };
    });
    return { name: name, pattern: pattern, hint: hint, cells: cells };
  }

  return [
    level("Ride the tile", "..=..#.#",
      "Stand on a tile and reflow: it carries you to its new spot.", 0),
    level("There and back", "...##...###",
      "The corner map shows where your tile will take you.", 3),
    level("Double take", "...##...##.=.#",
      "Wide tiles leave holes behind them when they wrap.", 6),
    level("Night shelf", "#...#.##...#.#..#",
      "Some tiles are only worth visiting for where they go.", 9),
    level("The long way up", "...###..#..##.##..##",
      "Reflow mid-jump and it waits until your feet are down.", 1),
  ];
});
