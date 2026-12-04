// Tracks whether the plan on screen has been saved, and whether it has been used (copied or viewed as orders).
(function () {
    // Signatures are opaque strings describing the plan and asset on screen.
    const create = initial => {
        let saved = null, exposed = null;
        return {
            expose: signature => { exposed = signature; },
            acknowledge: () => { exposed = null; },
            markSaved: signature => { saved = signature; exposed = null; },
            hasUnsavedChanges: signature => (saved === null ? signature !== initial : signature !== saved),
            needsSaveBeforeChange: signature => exposed !== null && exposed === signature && signature !== saved,
            shouldPromptOnLeave: signature => (saved === null ? signature !== initial || exposed !== null : signature !== saved)
        };
    };
    window.OrderSkewSession = { create };
})();
