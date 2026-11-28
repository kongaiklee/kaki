/* Kaki - the demo work email (Kong's pick 19:3x: "Demo email, simulated"). Built only on window.kaki, like friend.js.
   Tap "Incoming email" (#email-btn): the page tells Kaki a work email has arrived; Kaki offers to read it, reads it on
   yes, takes the user's spoken reply, reads back a short draft and saves it with save_email_draft.
   NOTHING IS EVER SENT: there is no send path in this file or anywhere in the app, and the sender is fictional. */
(function () {
  "use strict";
  var k = window.kaki, btn = document.getElementById("email-btn");
  if (!k || !btn) return;

  // Fictional sender and content (no real person or company).
  var EMAIL = {
    from: "Mei, design team",
    subject: "Tomorrow's review",
    body: "Can we push the 9 am review to 10? Running late from a client call.",
  };
  var drafts = [];

  // The tool Kaki calls once the user is happy with the draft. It only stores the draft in this page.
  k.registerTool("save_email_draft", function (args) {
    var d = {
      to: (args && args.to) || "Mei",
      subject: (args && args.subject) || "Re: " + EMAIL.subject,
      body: String((args && args.body) || "").slice(0, 600),
      saved_at: new Date().toISOString(),
      sent: false,
    };
    drafts.push(d);
    btn.setAttribute("aria-pressed", "false");
    setLabel("Email");
    k.setCaption('Draft to ' + d.to + ' saved, not sent: "' + d.body + '"', "Kaki, draft saved");
    return { saved: true, sent: false, note: "Saved as a draft in the app. Nothing was sent." };
  });

  function setLabel(t) { var s = btn.querySelector(".btn-text"); if (s) s.textContent = t; }

  btn.addEventListener("click", function () {
    btn.setAttribute("aria-pressed", "true");
    setLabel("Email open");
    var spoke = k.sendContext(
      'work email (a simulated demo): a new work email just arrived from Mei on the design team. Subject: "' +
        EMAIL.subject + '". Body: "' + EMAIL.body + '". Say exactly: "Quick one from work, want me to read it?" and wait ' +
        "for the user. Follow the work email rule in your instructions: read it only on yes, draft their reply, save it " +
        "with save_email_draft, never send it, then get back to the walk.",
      { speak: true }
    );
    if (!spoke) {
      // Voice off: the caption shows the email so the demo still reads on screen.
      k.setCaption('Quick one from work. Mei (design team): "' + EMAIL.body + '" Press Talk to draft a reply by voice.', "Kaki, work email");
    }
  });

  window.kakiEmail = { email: EMAIL, drafts: drafts };
})();
