// Copy buttons for the BoxBox TFT Community Patch page.
// Wired to the two textareas by data-target; the bookmarklet code itself
// lives in the textareas, so this file never contains it.
(function () {
  var buttons = document.querySelectorAll("button.copy");
  for (var i = 0; i < buttons.length; i++) {
    (function (btn) {
      var label = btn.textContent;
      btn.addEventListener("click", function () {
        var ta = document.getElementById(btn.getAttribute("data-target"));
        if (!ta) return;
        var done = function () {
          btn.textContent = "Copied!";
          setTimeout(function () {
            btn.textContent = label;
          }, 2000);
        };
        ta.select();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(ta.value).then(done, function () {
            try {
              document.execCommand("copy");
              done();
            } catch (e) {}
          });
        } else {
          try {
            document.execCommand("copy");
            done();
          } catch (e) {}
        }
      });
    })(buttons[i]);
  }
})();
