// OrderSkew: How It Works modal and guided setup bindings (called from main.events.workspace.js)
(function () {
    window.OrderSkewBindIntroEvents = function (App, els) {
        const howItWorksModal = document.getElementById('how-it-works-modal');
        const howItWorksVolumeChart = document.getElementById('how-it-works-volume-chart');
        const howItWorksValueChart = document.getElementById('how-it-works-value-chart');

        const toggleHowItWorks = (show) => {
            if (!howItWorksModal) return;
            howItWorksModal.classList.toggle('open', show);
            if (show && window.drawHowItWorksChart) {
                if (howItWorksVolumeChart) {
                    window.drawHowItWorksChart('#how-it-works-volume-chart svg', 100, false);
                }
                if (howItWorksValueChart) {
                    window.drawHowItWorksChart('#how-it-works-value-chart svg', 100, true);
                }
            }
        };

        const howItWorksBackdrop = document.getElementById('how-it-works-backdrop');
        const howItWorksClose = document.getElementById('how-it-works-close');
        if (howItWorksBackdrop) howItWorksBackdrop.addEventListener('click', () => toggleHowItWorks(false));
        if (howItWorksClose) howItWorksClose.addEventListener('click', () => toggleHowItWorks(false));

        const howItWorksBtn = document.getElementById('how-it-works-btn');
        if (howItWorksBtn) howItWorksBtn.addEventListener('click', () => toggleHowItWorks(true));

        const startOverBtn = document.getElementById('start-over-btn');
        if (startOverBtn) {
            startOverBtn.addEventListener('click', () => {
                SetupWizard.prepare();
                SetupWizard.show();
            });
        }

        window._orderSkewToggleHowItWorks = toggleHowItWorks;
    };
})();
