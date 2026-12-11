(function () {
    'use strict';

    // =========================================================================
    // CONSTANTES DE CONFIGURATION DU JEU
    // =========================================================================
    const CONFIG = {
        SPRINT_LABEL: 'Sprint 1',
        INITIAL_POINTS: 30,          // Points restants au début du sprint
        SPRINT_DURATION: 60,         // Durée totale du sprint en secondes
        PENALTY_WRONG_ANSWER: 5,     // Points ajoutés si mauvaise réponse (scope creep / dette)
        BONUS_CORRECT_ANSWER: -3,    // Points retirés si bonne réponse (résolution rapide)

        // Dimensions logiques internes du canvas (ratio 16:9)
        CANVAS_WIDTH: 900,
        CANVAS_HEIGHT: 500,

        // Marges du graphique Burndown à l'intérieur du canvas
        PADDING_TOP: 65,
        PADDING_RIGHT: 50,
        PADDING_BOTTOM: 55,
        PADDING_LEFT: 65,

        // Physique du saut du personnage
        PLAYER_WIDTH: 24,
        PLAYER_HEIGHT: 24,
        JUMP_FORCE: -500,            // Impulsion verticale (pixels/sec)
        GRAVITY: 1150,               // Gravité (pixels/sec²)
        JUMP_EXTRA_TIME_PER_SEC: 3.2, // Secondes de sprint avancées en plus par seconde en l'air

        // Gestion des obstacles ("Bugs")
        BUG_WIDTH: 18,
        BUG_HEIGHT: 18,
        BUG_SPAWN_MIN: 1.0,          // Délai min avant le bug suivant, après réponse/esquive (secondes)
        BUG_SPAWN_MAX: 2.5,          // Délai max avant le bug suivant, après réponse/esquive (secondes)
        BUG_LOOKAHEAD_SEC: 6.5       // Anticipation temporelle devant le joueur (secondes)
    };

    // =========================================================================
    // INITIALISATION DU NAMESPACE GLOBAL
    // =========================================================================
    window.BR = window.BR || {};

    // =========================================================================
    // ÉTAT INTERNE DU MOTEUR DE JEU
    // =========================================================================
    let canvas = null;
    let ctx = null;
    let animationFrameId = null;
    let lastTimestamp = 0;

    let isRunning = false;
    let isPaused = false;

    // Données de la partie en cours
    let elapsedTime = 0;
    let remainingPoints = CONFIG.INITIAL_POINTS;
    let maxChartPoints = CONFIG.INITIAL_POINTS; // S'adapte si la courbe dépasse 30 pts
    let historyPoints = [];                     // Historique [{ time, points }]
    let answers = [];                           // Historique [{ notion, correct }]

    // État du joueur (saut par rapport à la courbe réelle)
    let jumpOffsetY = 0;                        // 0 = posé sur la courbe, < 0 = en l'air
    let jumpVelocityY = 0;

    // Obstacles actifs sur la trajectoire
    let bugs = [];
    let nextBugTime = null;                     // null = aucun bug planifié (un bug est en attente)

    // =========================================================================
    // INITIALISATION DU DOM ET DES ÉCOUTEURS
    // =========================================================================

    /**
     * Crée le canvas dans #game-root s'il n'existe pas encore.
     */
    function ensureCanvas() {
        const root = document.getElementById('game-root');
        if (!root) {
            console.error('[Burndown Runner] Conteneur #game-root introuvable dans le DOM.');
            return false;
        }

        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.width = CONFIG.CANVAS_WIDTH;
            canvas.height = CONFIG.CANVAS_HEIGHT;
            canvas.className = 'br-canvas';
            canvas.setAttribute('tabindex', '0');
            canvas.setAttribute('aria-label', 'Zone de jeu Burndown Runner');

            root.innerHTML = '';
            root.appendChild(canvas);
            ctx = canvas.getContext('2d');

            bindInputs();
        }

        return true;
    }

    /**
     * Déclenche un saut si le joueur est au sol et que le jeu est actif.
     */
    function triggerJump() {
        if (!isRunning || isPaused) return;
        if (jumpOffsetY === 0) {
            jumpVelocityY = CONFIG.JUMP_FORCE;
        }
    }

    /**
     * Attache les contrôles clavier (Espace) et souris/tactile (clic).
     */
    function bindInputs() {
        window.addEventListener('keydown', function (event) {
            if (event.code === 'Space' && isRunning && !isPaused) {
                event.preventDefault();
                triggerJump();
            }
        });

        canvas.addEventListener('pointerdown', function (event) {
            event.preventDefault();
            triggerJump();
        });
    }

    // =========================================================================
    // CONVERSION COORDONNÉES MÉTIER <-> PIXELS CANVAS
    // =========================================================================

    function getPlotArea() {
        return {
            x: CONFIG.PADDING_LEFT,
            y: CONFIG.PADDING_TOP,
            width: CONFIG.CANVAS_WIDTH - CONFIG.PADDING_LEFT - CONFIG.PADDING_RIGHT,
            height: CONFIG.CANVAS_HEIGHT - CONFIG.PADDING_TOP - CONFIG.PADDING_BOTTOM
        };
    }

    /**
     * Convertit un temps écoulé (0 -> SPRINT_DURATION) en coordonnée X.
     */
    function timeToX(timeSec) {
        const plot = getPlotArea();
        const ratio = Math.min(Math.max(timeSec / CONFIG.SPRINT_DURATION, 0), 1);
        return plot.x + ratio * plot.width;
    }

    /**
     * Convertit un nombre de points (0 -> maxChartPoints) en coordonnée Y.
     */
    function pointsToY(points) {
        const plot = getPlotArea();
        const clamped = Math.max(0, points);
        const ratio = clamped / maxChartPoints;
        return plot.y + plot.height - ratio * plot.height;
    }

    // =========================================================================
    // LOGIQUE MÉTIER & BOUCLE DE JEU
    // =========================================================================

    /**
     * Indique si un bug est encore « en jeu » : affiché, ni esquivé ni répondu.
     */
    function hasPendingBug() {
        return bugs.some(function (b) {
            return !b.resolved && !b.cleared;
        });
    }

    /**
     * Planifie l'apparition du prochain bug devant le joueur.
     * N'est appelée qu'une fois le bug précédent esquivé ou sa question répondue.
     */
    function scheduleNextBug() {
        const delay =
            CONFIG.BUG_SPAWN_MIN +
            Math.random() * (CONFIG.BUG_SPAWN_MAX - CONFIG.BUG_SPAWN_MIN);
        nextBugTime = elapsedTime + delay;
    }

    /**
     * Fait apparaître un bug plus loin sur la ligne temporelle du sprint,
     * calé sur la hauteur estimée de la courbe lors du passage du joueur.
     */
    function spawnBug() {
        const targetTime = elapsedTime + CONFIG.BUG_LOOKAHEAD_SEC;
        if (targetTime >= CONFIG.SPRINT_DURATION - 2) return;
        // Un seul bug à la fois : le suivant attend la résolution du précédent
        if (hasPendingBug()) return;

        const naturalBurnRate = CONFIG.INITIAL_POINTS / CONFIG.SPRINT_DURATION;
        const expectedPointsAtBug = Math.max(
            0,
            remainingPoints - naturalBurnRate * (targetTime - elapsedTime)
        );

        bugs.push({
            time: targetTime,
            targetPoints: expectedPointsAtBug,
            resolved: false,
            cleared: false
        });
    }

    /**
     * Gère la collision avec un bug : pause, appel au quiz, puis ajustement des points.
     */
    function handleBugCollision(bug) {
        bug.resolved = true;
        pause();

        const onQuizAnswered = function (result) {
            const isCorrect = Boolean(result && result.correct);
            const notion = (result && result.notion) ? result.notion : 'Agilité générale';

            answers.push({
                notion: notion,
                correct: isCorrect
            });

            // Application du modificateur de points
            const delta = isCorrect ? CONFIG.BONUS_CORRECT_ANSWER : CONFIG.PENALTY_WRONG_ANSWER;
            remainingPoints = Math.max(0, remainingPoints + delta);

            // Ajuste l'échelle verticale du graphique si les pénalités dépassent le plafond initial
            if (remainingPoints > maxChartPoints) {
                maxChartPoints = Math.ceil(remainingPoints / 5) * 5;
            }

            // Enregistre le saut brutal sur la courbe réelle
            historyPoints.push({
                time: elapsedTime,
                points: remainingPoints
            });

            // Vérifie immédiatement si le bonus a permis d'atteindre 0 point
            if (remainingPoints <= 0) {
                endGame(true);
                return;
            }

            // La question est répondue : le bug suivant peut maintenant être planifié
            scheduleNextBug();
            resume();
        };

        // Appel au module Quiz du collègue ou fallback autonome
        if (window.BR.quiz && typeof window.BR.quiz.ask === 'function') {
            try {
                window.BR.quiz.ask(onQuizAnswered);
            } catch (error) {
                // Évite de bloquer la partie en pause si le quiz échoue
                console.error('[Burndown Runner] Erreur du quiz :', error);
                onQuizAnswered({ correct: false, notion: 'Quiz indisponible' });
            }
        } else {
            // Simulation autonome si BR.quiz n'est pas encore chargé
            setTimeout(function () {
                onQuizAnswered({
                    correct: true,
                    notion: 'Simulation (BR.quiz absent)'
                });
            }, 300);
        }
    }

    /**
     * Met à jour l'état du jeu à chaque frame.
     */
    function update(dt) {
        const isAirborne = jumpOffsetY < 0 || jumpVelocityY !== 0;

        // Avance horizontale accélérée pendant un saut pour franchir l'obstacle
        const timeStep = isAirborne
            ? dt * (1 + CONFIG.JUMP_EXTRA_TIME_PER_SEC)
            : dt;
        elapsedTime += timeStep;

        // 1. Diminution naturelle des points au fil du temps (vélocité de base)
        const naturalBurnRate = CONFIG.INITIAL_POINTS / CONFIG.SPRINT_DURATION;
        remainingPoints = Math.max(0, remainingPoints - naturalBurnRate * timeStep);

        historyPoints.push({
            time: elapsedTime,
            points: remainingPoints
        });

        // 2. Mise à jour de la physique du saut
        if (isAirborne) {
            jumpOffsetY += jumpVelocityY * dt;
            jumpVelocityY += CONFIG.GRAVITY * dt;

            if (jumpOffsetY >= 0) {
                jumpOffsetY = 0;
                jumpVelocityY = 0;
            }
        }

        // 3. Apparition des obstacles "bug" (seulement si aucun bug n'est en attente)
        if (nextBugTime !== null && elapsedTime >= nextBugTime && !hasPendingBug()) {
            nextBugTime = null;
            spawnBug();
        }

        // 4. Détection de collision entre le joueur et les bugs actifs
        const playerX = timeToX(elapsedTime) - CONFIG.PLAYER_WIDTH / 2;
        const playerY = pointsToY(remainingPoints) - CONFIG.PLAYER_HEIGHT + jumpOffsetY;

        for (let i = 0; i < bugs.length; i++) {
            const bug = bugs[i];
            if (bug.resolved || bug.cleared) continue;

            const bugX = timeToX(bug.time) - CONFIG.BUG_WIDTH / 2;
            const bugY = pointsToY(bug.targetPoints) - CONFIG.BUG_HEIGHT;

            // Le joueur a passé l'obstacle sans toucher
            if (playerX > bugX + CONFIG.BUG_WIDTH) {
                bug.cleared = true;
                scheduleNextBug(); // Bug esquivé : pas de question, on prépare le suivant
                continue;
            }

            const overlapsX =
                playerX + CONFIG.PLAYER_WIDTH > bugX + 2 &&
                playerX < bugX + CONFIG.BUG_WIDTH - 2;

            const overlapsY =
                playerY + CONFIG.PLAYER_HEIGHT > bugY + 4 &&
                playerY < bugY + CONFIG.BUG_HEIGHT;

            if (overlapsX && overlapsY) {
                handleBugCollision(bug);
                return;
            }
        }

        // 5. Conditions de fin de partie (US-04)
        if (remainingPoints <= 0) {
            remainingPoints = 0;
            endGame(true);
        } else if (elapsedTime >= CONFIG.SPRINT_DURATION) {
            elapsedTime = CONFIG.SPRINT_DURATION;
            endGame(false);
        }
    }

    /**
     * Termine la partie, stoppe la boucle et notifie l'écran de fin.
     */
    function endGame(victory) {
        isRunning = false;
        isPaused = false;

        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }

        // Rendu final propre avant l'affichage de l'écran de fin
        render();

        const result = {
            victory: victory,
            remaining: Math.ceil(remainingPoints),
            answers: answers.slice()
        };

        if (typeof window.BR.onGameEnd === 'function') {
            window.BR.onGameEnd(result);
        } else {
            console.log('[Burndown Runner] Fin de partie (BR.onGameEnd absent) :', result);
        }
    }

    /**
     * Boucle principale pilotée par requestAnimationFrame.
     */
    function gameLoop(timestamp) {
        if (!isRunning || isPaused) return;

        const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.1);
        lastTimestamp = timestamp;

        update(dt);

        if (isRunning && !isPaused) {
            render();
            animationFrameId = requestAnimationFrame(gameLoop);
        }
    }

    // =========================================================================
    // RENDU GRAPHIQUE 2D (CANVAS)
    // =========================================================================

    function render() {
        if (!ctx) return;

        const plot = getPlotArea();

        // Nettoyage complet du canvas
        ctx.clearRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);

        // 1. Bandeau supérieur (HUD)
        drawHUD();

        // 2. Grille et axes du Burndown Chart
        drawAxesAndGrid(plot);

        // 3. Courbe idéale en pointillés (de INITIAL_POINTS à 0)
        drawIdealLine();

        // 4. Courbe réelle tracée jusqu'à l'instant t
        drawActualLine();

        // 5. Obstacles "Bug" (rectangles rouges)
        drawBugs();

        // 6. Personnage (rectangle vert) sur la courbe réelle
        drawPlayer();
    }

    function drawHUD() {
        const timeLeft = Math.max(0, Math.ceil(CONFIG.SPRINT_DURATION - elapsedTime));
        const displayPoints = Math.ceil(remainingPoints);

        ctx.save();
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
        ctx.textBaseline = 'middle';

        // Gauche : Nom du sprint
        ctx.textAlign = 'left';
        ctx.fillText(CONFIG.SPRINT_LABEL, CONFIG.PADDING_LEFT, 32);

        // Centre : Points restants
        ctx.textAlign = 'center';
        ctx.fillStyle = displayPoints <= 5 ? '#4ade80' : '#38bdf8';
        ctx.fillText('Points restants : ' + displayPoints + ' pts', CONFIG.CANVAS_WIDTH / 2, 32);

        // Droite : Chrono
        ctx.textAlign = 'right';
        ctx.fillStyle = timeLeft <= 10 ? '#f87171' : '#f8fafc';
        ctx.fillText('Chrono : ' + timeLeft + 's', CONFIG.CANVAS_WIDTH - CONFIG.PADDING_RIGHT, 32);
        ctx.restore();
    }

    function drawAxesAndGrid(plot) {
        ctx.save();

        // Lignes horizontales de repère tous les 5 points
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        for (let pts = 0; pts <= maxChartPoints; pts += 5) {
            const y = pointsToY(pts);
            ctx.beginPath();
            ctx.moveTo(plot.x, y);
            ctx.lineTo(plot.x + plot.width, y);
            ctx.stroke();

            ctx.fillText(pts + ' pts', plot.x - 10, y);
        }

        // Axes principaux (Ordonnées Y et Abscisses X)
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(plot.x, plot.y);
        ctx.lineTo(plot.x, plot.y + plot.height);
        ctx.lineTo(plot.x + plot.width, plot.y + plot.height);
        ctx.stroke();

        // Repères temporels sur l'axe X (toutes les 10s)
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let t = 0; t <= CONFIG.SPRINT_DURATION; t += 10) {
            const x = timeToX(t);
            ctx.fillText(t + 's', x, plot.y + plot.height + 10);
        }

        ctx.restore();
    }

    function drawIdealLine() {
        ctx.save();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);

        ctx.beginPath();
        ctx.moveTo(timeToX(0), pointsToY(CONFIG.INITIAL_POINTS));
        ctx.lineTo(timeToX(CONFIG.SPRINT_DURATION), pointsToY(0));
        ctx.stroke();
        ctx.restore();
    }

    function drawActualLine() {
        if (historyPoints.length < 1) return;

        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';

        ctx.beginPath();
        ctx.moveTo(timeToX(historyPoints[0].time), pointsToY(historyPoints[0].points));

        for (let i = 1; i < historyPoints.length; i++) {
            ctx.lineTo(timeToX(historyPoints[i].time), pointsToY(historyPoints[i].points));
        }

        ctx.stroke();
        ctx.restore();
    }

    function drawBugs() {
        ctx.save();
        for (let i = 0; i < bugs.length; i++) {
            const bug = bugs[i];
            if (bug.resolved) continue;

            const bx = timeToX(bug.time) - CONFIG.BUG_WIDTH / 2;
            const by = pointsToY(bug.targetPoints) - CONFIG.BUG_HEIGHT;

            // Rectangle rouge représentant le bug (légèrement estompé une fois esquivé)
            ctx.fillStyle = bug.cleared ? 'rgba(239, 68, 68, 0.35)' : '#ef4444';
            ctx.fillRect(bx, by, CONFIG.BUG_WIDTH, CONFIG.BUG_HEIGHT);

            // Étiquette "BUG" au-dessus de l'obstacle
            ctx.fillStyle = bug.cleared ? 'rgba(252, 165, 165, 0.4)' : '#fca5a5';
            ctx.font = 'bold 10px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('BUG', bx + CONFIG.BUG_WIDTH / 2, by - 5);
        }
        ctx.restore();
    }

    function drawPlayer() {
        const px = timeToX(elapsedTime) - CONFIG.PLAYER_WIDTH / 2;
        const py = pointsToY(remainingPoints) - CONFIG.PLAYER_HEIGHT + jumpOffsetY;

        ctx.save();
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(px, py, CONFIG.PLAYER_WIDTH, CONFIG.PLAYER_HEIGHT);

        // Bordure claire pour bien détacher le personnage du fond
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2;
        ctx.strokeRect(px, py, CONFIG.PLAYER_WIDTH, CONFIG.PLAYER_HEIGHT);
        ctx.restore();
    }

    // =========================================================================
    // API PUBLIQUE EXPOSÉE SUR window.BR.game
    // =========================================================================

    /**
     * Lance ou relance une partie avec remise à zéro complète.
     */
    function start() {
        if (!ensureCanvas()) return;

        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }

        // Réinitialisation complète des variables d'état
        elapsedTime = 0;
        remainingPoints = CONFIG.INITIAL_POINTS;
        maxChartPoints = CONFIG.INITIAL_POINTS;
        historyPoints = [{ time: 0, points: CONFIG.INITIAL_POINTS }];
        answers = [];
        jumpOffsetY = 0;
        jumpVelocityY = 0;
        bugs = [];

        isRunning = true;
        isPaused = false;

        scheduleNextBug();
        canvas.focus();

        lastTimestamp = performance.now();
        render();
        animationFrameId = requestAnimationFrame(gameLoop);
    }

    /**
     * Met la boucle de jeu en pause.
     */
    function pause() {
        if (!isRunning || isPaused) return;
        isPaused = true;
        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }
    }

    /**
     * Reprend la boucle de jeu après une pause.
     */
    function resume() {
        if (!isRunning || !isPaused) return;
        isPaused = false;
        lastTimestamp = performance.now();
        animationFrameId = requestAnimationFrame(gameLoop);
    }

    window.BR.game = {
        start: start,
        pause: pause,
        resume: resume
    };
})();