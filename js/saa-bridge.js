// saa-bridge.js — include once per activity (Swift AI Academy activity messaging contract)
(function () {
  var ctx = null, listeners = [];
  function send(type, payload) {
    window.parent.postMessage({ saa: 1, type: type, payload: payload || {} }, "*");
  }
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (m && m.saa === 1 && m.type === "saa:context") {
      ctx = m.payload;
      listeners.forEach(function (fn) { fn(ctx); });
    }
  });
  window.SAA = {
    onContext: function (fn) { listeners.push(fn); if (ctx) fn(ctx); },
    respond:   function (responses) { send("saa:response", { responses: responses }); },
    score:     function (score, total, passed) { send("saa:score", { score: score, total: total, passed: passed }); },
    saveState: function (state) { send("saa:state", { state: state }); },
    complete:  function () { send("saa:complete"); }
  };
  send("saa:ready");
})();
