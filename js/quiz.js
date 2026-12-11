(function () {
    'use strict';

    window.BR = window.BR || {};

    let previousQuestionIndex = -1;

    function chooseQuestionIndex(questions) {
        if (questions.length === 1) return 0;

        let index;
        do {
            index = Math.floor(Math.random() * questions.length);
        } while (index === previousQuestionIndex);

        previousQuestionIndex = index;
        return index;
    }

    function createElement(tagName, className, text) {
        const element = document.createElement(tagName);
        if (className) element.className = className;
        if (typeof text === 'string') element.textContent = text;
        return element;
    }

    function ask(callback) {
        if (typeof callback !== 'function') {
            throw new TypeError('BR.quiz.ask attend une fonction callback.');
        }

        const questions = window.BR.questions;
        if (!Array.isArray(questions) || questions.length === 0) {
            throw new Error('Aucune question disponible dans BR.questions.');
        }

        if (document.querySelector('.br-quiz-overlay')) {
            throw new Error('Une question BR.quiz est déjà affichée.');
        }

        const questionIndex = chooseQuestionIndex(questions);
        const question = questions[questionIndex];
        previousQuestionIndex = questionIndex;

        if (!question || !Array.isArray(question.choix) ||
            question.choix.length < 3 || question.choix.length > 4 ||
            !Number.isInteger(question.bonne) ||
            question.bonne < 0 || question.bonne >= question.choix.length) {
            throw new Error('La question sélectionnée dans BR.questions est invalide.');
        }

        const overlay = createElement('div', 'br-quiz-overlay');
        overlay.setAttribute('role', 'presentation');

        const dialog = createElement('section', 'br-quiz-dialog');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'br-quiz-title');
        dialog.setAttribute('aria-describedby', 'br-quiz-question');

        const title = createElement('h2', 'br-quiz-title', 'Bug en production');
        title.id = 'br-quiz-title';

        const prompt = createElement('p', 'br-quiz-question', question.question);
        prompt.id = 'br-quiz-question';

        const choices = createElement('div', 'br-quiz-choices');
        choices.setAttribute('role', 'group');
        choices.setAttribute('aria-label', 'Choix de réponse');

        const explanation = createElement('p', 'br-quiz-explanation');
        explanation.setAttribute('aria-live', 'polite');
        explanation.hidden = true;

        const continueButton = createElement('button', 'br-quiz-continue', 'Continuer');
        continueButton.type = 'button';
        continueButton.hidden = true;

        let answered = false;
        let selectedCorrectly = false;

        question.choix.forEach(function (choice, index) {
            const button = createElement('button', 'br-quiz-choice', choice);
            button.type = 'button';
            button.addEventListener('click', function () {
                if (answered) return;
                answered = true;
                selectedCorrectly = index === question.bonne;

                Array.prototype.forEach.call(choices.children, function (choiceButton, choiceIndex) {
                    choiceButton.disabled = true;
                    if (choiceIndex === question.bonne) {
                        choiceButton.classList.add('is-correct');
                    } else if (choiceIndex === index) {
                        choiceButton.classList.add('is-incorrect');
                    }
                });

                explanation.textContent = question.explication;
                explanation.hidden = false;
                continueButton.hidden = false;
                continueButton.focus();
            });
            choices.appendChild(button);
        });

        continueButton.addEventListener('click', function () {
            if (!answered) return;

            overlay.remove();
            callback({
                correct: selectedCorrectly,
                notion: question.notion
            });
        });

        dialog.appendChild(title);
        dialog.appendChild(prompt);
        dialog.appendChild(choices);
        dialog.appendChild(explanation);
        dialog.appendChild(continueButton);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        const firstChoice = choices.querySelector('button');
        if (firstChoice) firstChoice.focus();
    }

    window.BR.quiz = {
        ask: ask
    };
})();
