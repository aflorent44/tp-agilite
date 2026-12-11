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

    // Palette graphique (néon sur fond nuit)
    const COLORS = {
        bgTop: '#0b1233',
        bgBottom: '#050816',
        grid: 'rgba(148, 163, 184, 0.07)',
        axis: 'rgba(203, 213, 225, 0.35)',
        label: '#64748b',
        text: '#e2e8f0',
        line: '#22d3ee',
        ideal: '#a78bfa',
        player: '#a3e635',
        playerDark: '#4d7c0f',
        bug: '#fb7185',
        bugDark: '#9f1239',
        good: '#4ade80',
        bad: '#f43f5e',
        warn: '#facc15'
    };

    const FONT_UI = '"Segoe UI", system-ui, -apple-system, sans-serif';
    const FONT_MONO = 'ui-monospace, "Cascadia Code", "SF Mono", Consolas, monospace';

    const reduceMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // =========================================================================
    // INITIALISATION DU NAMESPACE GLOBAL
    // =========================================================================
    window.BR = window.BR || {};

    // =========================================================================
    // ÉTAT INTERNE DU MOTEUR DE JEU
    // =========================================================================
    let canvas = null;
    let ctx = null;
    let bgCache = null;                         // Fond pré-rendu (dégradé + halo)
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

    // Effets visuels (purement décoratifs, sans impact sur le gameplay)
    let clock = 0;                              // Temps réel écoulé (animations)
    let particles = [];
    let floaters = [];                          // Textes flottants (+5 pts, Esquivé !...)
    let trail = [];                             // Traînée du joueur
    let shakeTime = 0;
    let shakeMagnitude = 0;
    let flash = { alpha: 0, color: COLORS.bad };
    let landSquash = 0;
    let dustTimer = 0;

    // =========================================================================
    // INITIALISATION DU DOM ET DES ÉCOUTEURS
    // =========================================================================

    /**
     * Crée le canvas dans #game-root s'il n'existe pas encore.
     * Le canvas est rendu en haute résolution sur les écrans HiDPI.
     */
    function ensureCanvas() {
        const root = document.getElementById('game-root');
        if (!root) {
            console.error('[Burndown Runner] Conteneur #game-root introuvable dans le DOM.');
            return false;
        }

        if (!canvas) {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);

            canvas = document.createElement('canvas');
            canvas.width = CONFIG.CANVAS_WIDTH * dpr;
            canvas.height = CONFIG.CANVAS_HEIGHT * dpr;
            canvas.className = 'br-canvas';
            canvas.setAttribute('tabindex', '0');
            canvas.setAttribute('aria-label', 'Zone de jeu Burndown Runner');

            root.innerHTML = '';
            root.appendChild(canvas);
            ctx = canvas.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            bgCache = buildBackground(dpr);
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
            const pos = getPlayerFoot();
            burst(pos.x, pos.y, 10, { color: COLORS.player, speed: 140, spread: Math.PI, angle: Math.PI / 2, life: 0.45, size: 2.5 });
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

    /** Position (centre bas) du joueur en pixels. */
    function getPlayerFoot() {
        return {
            x: timeToX(elapsedTime),
            y: pointsToY(remainingPoints) + jumpOffsetY
        };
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

        const bug = {
            time: targetTime,
            targetPoints: expectedPointsAtBug,
            resolved: false,
            cleared: false,
            bornAt: clock
        };
        bugs.push(bug);

        // Effet d'apparition (« glitch » rouge)
        const bx = timeToX(bug.time);
        const by = pointsToY(bug.targetPoints) - CONFIG.BUG_HEIGHT / 2;
        burst(bx, by, 14, { color: COLORS.bug, speed: 120, life: 0.5, size: 2 });
    }

    /**
     * Gère la collision avec un bug : pause, appel au quiz, puis ajustement des points.
     */
    function handleBugCollision(bug) {
        bug.resolved = true;

        // Impact : flash rouge + éclats, affichés sous la fenêtre du quiz
        const foot = getPlayerFoot();
        triggerFlash(COLORS.bad, 0.35);
        burst(foot.x, foot.y - CONFIG.PLAYER_HEIGHT / 2, 24, { color: COLORS.bug, speed: 220, life: 0.7, size: 3 });
        render();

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

            // Retour visuel de la réponse
            const pos = getPlayerFoot();
            if (isCorrect) {
                floatText(pos.x, pos.y - 40, delta + ' pts', COLORS.good, 22);
                burst(pos.x, pos.y - 12, 30, { color: COLORS.good, speed: 240, life: 0.9, size: 3 });
                triggerFlash(COLORS.good, 0.18);
            } else {
                floatText(pos.x, pos.y - 40, '+' + delta + ' pts', COLORS.bad, 22);
                burst(pos.x, pos.y - 12, 26, { color: COLORS.bad, speed: 200, life: 0.8, size: 3 });
                triggerFlash(COLORS.bad, 0.25);
                shake(9, 0.4);
            }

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

                // Atterrissage : écrasement + poussière
                landSquash = 1;
                const foot = getPlayerFoot();
                burst(foot.x, foot.y, 12, { color: '#cbd5e1', speed: 110, spread: Math.PI / 2.2, angle: -Math.PI / 2, life: 0.4, size: 2, gravity: 300 });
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
                floatText(bugX + CONFIG.BUG_WIDTH / 2, bugY - 22, 'Esquivé !', COLORS.line, 16);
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
        updateEffects(dt);

        if (isRunning && !isPaused) {
            render();
            animationFrameId = requestAnimationFrame(gameLoop);
        }
    }

    // =========================================================================
    // EFFETS VISUELS (particules, textes flottants, secousses)
    // =========================================================================

    function burst(x, y, count, opts) {
        if (reduceMotion) count = Math.ceil(count / 3);
        const spread = opts.spread !== undefined ? opts.spread : Math.PI * 2;
        const baseAngle = opts.angle !== undefined ? opts.angle : 0;
        for (let i = 0; i < count; i++) {
            // Angle en convention canvas (y vers le bas) : -PI/2 = vers le haut
            const a = baseAngle - spread / 2 + Math.random() * spread;
            const s = opts.speed * (0.35 + Math.random() * 0.65);
            particles.push({
                x: x,
                y: y,
                vx: Math.cos(a) * s,
                vy: Math.sin(a) * s,
                life: opts.life * (0.6 + Math.random() * 0.4),
                maxLife: opts.life,
                size: opts.size * (0.6 + Math.random() * 0.8),
                color: opts.color,
                gravity: opts.gravity !== undefined ? opts.gravity : 380
            });
        }
    }

    function floatText(x, y, text, color, size) {
        floaters.push({ x: x, y: y, text: text, color: color, size: size, life: 1.2, maxLife: 1.2 });
    }

    function shake(magnitude, duration) {
        if (reduceMotion) return;
        shakeMagnitude = magnitude;
        shakeTime = duration;
    }

    function triggerFlash(color, alpha) {
        flash.color = color;
        flash.alpha = reduceMotion ? alpha / 2 : alpha;
    }

    function updateEffects(dt) {
        clock += dt;

        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life -= dt;
            if (p.life <= 0) { particles.splice(i, 1); continue; }
            p.vy += p.gravity * dt;
            p.vx *= 0.98;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
        }

        for (let i = floaters.length - 1; i >= 0; i--) {
            const f = floaters[i];
            f.life -= dt;
            f.y -= 38 * dt;
            if (f.life <= 0) floaters.splice(i, 1);
        }

        if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
        flash.alpha = Math.max(0, flash.alpha - dt * 1.2);
        landSquash = Math.max(0, landSquash - dt * 5);

        // Traînée du joueur
        const foot = getPlayerFoot();
        trail.push({ x: foot.x, y: foot.y, air: jumpOffsetY < 0 });
        if (trail.length > 14) trail.shift();

        // Petite poussière en courant
        if (jumpOffsetY === 0 && !reduceMotion) {
            dustTimer -= dt;
            if (dustTimer <= 0) {
                dustTimer = 0.09;
                particles.push({
                    x: foot.x - CONFIG.PLAYER_WIDTH / 2,
                    y: foot.y - 1,
                    vx: -30 - Math.random() * 40,
                    vy: -20 - Math.random() * 30,
                    life: 0.35, maxLife: 0.35,
                    size: 1.5 + Math.random(),
                    color: 'rgba(163, 230, 53, 0.8)',
                    gravity: 120
                });
            }
        }
    }

    // =========================================================================
    // RENDU GRAPHIQUE 2D (CANVAS)
    // =========================================================================

    /** Pré-rend le fond (dégradé, halos, vignette) dans un canvas hors écran. */
    function buildBackground(dpr) {
        const off = document.createElement('canvas');
        off.width = CONFIG.CANVAS_WIDTH * dpr;
        off.height = CONFIG.CANVAS_HEIGHT * dpr;
        const c = off.getContext('2d');
        c.scale(dpr, dpr);

        const W = CONFIG.CANVAS_WIDTH;
        const H = CONFIG.CANVAS_HEIGHT;

        const g = c.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, COLORS.bgTop);
        g.addColorStop(1, COLORS.bgBottom);
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);

        const halo1 = c.createRadialGradient(W * 0.2, H * 0.1, 0, W * 0.2, H * 0.1, W * 0.55);
        halo1.addColorStop(0, 'rgba(139, 92, 246, 0.18)');
        halo1.addColorStop(1, 'rgba(139, 92, 246, 0)');
        c.fillStyle = halo1;
        c.fillRect(0, 0, W, H);

        const halo2 = c.createRadialGradient(W * 0.9, H * 0.95, 0, W * 0.9, H * 0.95, W * 0.5);
        halo2.addColorStop(0, 'rgba(34, 211, 238, 0.12)');
        halo2.addColorStop(1, 'rgba(34, 211, 238, 0)');
        c.fillStyle = halo2;
        c.fillRect(0, 0, W, H);

        // Trame de points discrète
        c.fillStyle = 'rgba(148, 163, 184, 0.06)';
        for (let x = 10; x < W; x += 20) {
            for (let y = 10; y < H; y += 20) {
                c.fillRect(x, y, 1, 1);
            }
        }

        // Vignette
        const v = c.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.7);
        v.addColorStop(0, 'rgba(0, 0, 0, 0)');
        v.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
        c.fillStyle = v;
        c.fillRect(0, 0, W, H);

        return off;
    }

    function roundRectPath(c, x, y, w, h, r) {
        const rr = Math.min(r, w / 2, h / 2);
        c.beginPath();
        c.moveTo(x + rr, y);
        c.arcTo(x + w, y, x + w, y + h, rr);
        c.arcTo(x + w, y + h, x, y + h, rr);
        c.arcTo(x, y + h, x, y, rr);
        c.arcTo(x, y, x + w, y, rr);
        c.closePath();
    }

    function render() {
        if (!ctx) return;

        const W = CONFIG.CANVAS_WIDTH;
        const H = CONFIG.CANVAS_HEIGHT;
        const plot = getPlotArea();

        // 0. Fond
        ctx.clearRect(0, 0, W, H);
        if (bgCache) ctx.drawImage(bgCache, 0, 0, W, H);

        // Secousse d'écran sur la scène (le HUD reste stable)
        ctx.save();
        if (shakeTime > 0) {
            const k = shakeMagnitude * (shakeTime / 0.4);
            ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
        }

        // 1. Grille et axes du Burndown Chart
        drawAxesAndGrid(plot);

        // 2. Courbe idéale en pointillés (de INITIAL_POINTS à 0)
        drawIdealLine();

        // 3. Courbe réelle tracée jusqu'à l'instant t
        drawActualLine(plot);

        // 4. Ligne « maintenant »
        drawNowLine(plot);

        // 5. Obstacles "Bug"
        drawBugs();

        // 6. Particules, traînée et personnage
        drawTrail();
        drawParticles();
        drawPlayer();

        // 7. Textes flottants
        drawFloaters();

        ctx.restore();

        // 8. Bandeau supérieur (HUD)
        drawHUD();

        // 9. Flash plein écran
        if (flash.alpha > 0) {
            ctx.save();
            ctx.globalAlpha = flash.alpha;
            ctx.fillStyle = flash.color;
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillRect(0, 0, W, H);
            ctx.restore();
        }
    }

    function drawHUD() {
        const timeLeft = Math.max(0, CONFIG.SPRINT_DURATION - elapsedTime);
        const displayPoints = Math.ceil(remainingPoints);
        const idealNow = CONFIG.INITIAL_POINTS * (1 - elapsedTime / CONFIG.SPRINT_DURATION);
        const ahead = remainingPoints <= idealNow + 0.5;

        ctx.save();
        ctx.textBaseline = 'middle';

        // Gauche : badge du sprint
        const sprintText = CONFIG.SPRINT_LABEL.toUpperCase();
        ctx.font = '700 12px ' + FONT_UI;
        const sw = ctx.measureText(sprintText).width + 34;
        roundRectPath(ctx, CONFIG.PADDING_LEFT, 18, sw, 28, 14);
        ctx.fillStyle = 'rgba(167, 139, 250, 0.12)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();

        const pulse = 0.55 + 0.45 * Math.sin(clock * 5);
        ctx.fillStyle = 'rgba(167, 139, 250,' + pulse + ')';
        ctx.beginPath();
        ctx.arc(CONFIG.PADDING_LEFT + 14, 32, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ddd6fe';
        ctx.textAlign = 'left';
        ctx.fillText(sprintText, CONFIG.PADDING_LEFT + 24, 32.5);

        // Centre : points restants + statut vs courbe idéale
        const cx = CONFIG.CANVAS_WIDTH / 2;
        const ptsColor = displayPoints <= 5 ? COLORS.good : COLORS.line;
        ctx.textAlign = 'center';
        ctx.font = '800 30px ' + FONT_MONO;
        ctx.shadowColor = ptsColor;
        ctx.shadowBlur = 16;
        ctx.fillStyle = ptsColor;
        ctx.fillText(String(displayPoints), cx - 22, 30);
        ctx.shadowBlur = 0;

        ctx.font = '600 11px ' + FONT_UI;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('PTS RESTANTS', cx + 2, 24);
        ctx.fillStyle = ahead ? COLORS.good : COLORS.bug;
        ctx.fillText(ahead ? '▼ en avance' : '▲ en retard', cx + 2, 39);

        // Droite : chrono circulaire
        const rx = CONFIG.CANVAS_WIDTH - CONFIG.PADDING_RIGHT - 16;
        const ry = 32;
        const ratio = timeLeft / CONFIG.SPRINT_DURATION;
        const urgent = timeLeft <= 10;
        const ringColor = urgent ? COLORS.bad : COLORS.warn;

        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
        ctx.beginPath();
        ctx.arc(rx, ry, 16, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = ringColor;
        ctx.lineCap = 'round';
        ctx.shadowColor = ringColor;
        ctx.shadowBlur = urgent ? 10 + 6 * Math.sin(clock * 10) : 8;
        ctx.beginPath();
        ctx.arc(rx, ry, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.fillStyle = urgent ? COLORS.bad : COLORS.text;
        ctx.font = '700 12px ' + FONT_MONO;
        ctx.textAlign = 'center';
        ctx.fillText(String(Math.ceil(timeLeft)), rx, ry + 1);

        ctx.textAlign = 'right';
        ctx.font = '600 11px ' + FONT_UI;
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('FIN DU SPRINT', rx - 26, ry + 1);

        ctx.restore();
    }

    function drawAxesAndGrid(plot) {
        ctx.save();

        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.fillStyle = COLORS.label;
        ctx.font = '11px ' + FONT_MONO;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        // Lignes horizontales de repère tous les 5 points
        for (let pts = 0; pts <= maxChartPoints; pts += 5) {
            const y = Math.round(pointsToY(pts)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(plot.x, y);
            ctx.lineTo(plot.x + plot.width, y);
            ctx.stroke();
            ctx.fillText(String(pts), plot.x - 12, y);
        }

        // Lignes verticales + repères temporels (toutes les 10s)
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let t = 0; t <= CONFIG.SPRINT_DURATION; t += 10) {
            const x = Math.round(timeToX(t)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, plot.y);
            ctx.lineTo(x, plot.y + plot.height);
            ctx.stroke();
            ctx.fillText(t + 's', x, plot.y + plot.height + 12);
        }

        // Axes principaux
        ctx.strokeStyle = COLORS.axis;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(plot.x, plot.y - 6);
        ctx.lineTo(plot.x, plot.y + plot.height);
        ctx.lineTo(plot.x + plot.width + 6, plot.y + plot.height);
        ctx.stroke();

        // Titres d'axes
        ctx.fillStyle = '#475569';
        ctx.font = '600 10px ' + FONT_UI;
        ctx.save();
        ctx.translate(16, plot.y + plot.height / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('STORY POINTS', 0, 0);
        ctx.restore();
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('TEMPS', plot.x + plot.width + 6, plot.y + plot.height + 30);

        // Ligne d'arrivée (0 pt) en surbrillance
        const zeroY = pointsToY(0);
        const finish = ctx.createLinearGradient(plot.x, 0, plot.x + plot.width, 0);
        finish.addColorStop(0, 'rgba(74, 222, 128, 0)');
        finish.addColorStop(1, 'rgba(74, 222, 128, 0.5)');
        ctx.strokeStyle = finish;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(plot.x, zeroY);
        ctx.lineTo(plot.x + plot.width, zeroY);
        ctx.stroke();

        ctx.restore();
    }

    function drawIdealLine() {
        const x0 = timeToX(0);
        const y0 = pointsToY(CONFIG.INITIAL_POINTS);
        const x1 = timeToX(CONFIG.SPRINT_DURATION);
        const y1 = pointsToY(0);

        ctx.save();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 8]);
        ctx.lineDashOffset = -clock * 12;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // Étiquette « Idéal » le long de la droite
        const angle = Math.atan2(y1 - y0, x1 - x0);
        ctx.setLineDash([]);
        ctx.translate(x0 + (x1 - x0) * 0.86, y0 + (y1 - y0) * 0.86);
        ctx.rotate(angle);
        ctx.fillStyle = 'rgba(196, 181, 253, 0.7)';
        ctx.font = 'italic 600 11px ' + FONT_UI;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('idéal', 0, -6);
        ctx.restore();
    }

    function traceHistory() {
        ctx.moveTo(timeToX(historyPoints[0].time), pointsToY(historyPoints[0].points));
        for (let i = 1; i < historyPoints.length; i++) {
            ctx.lineTo(timeToX(historyPoints[i].time), pointsToY(historyPoints[i].points));
        }
    }

    function drawActualLine(plot) {
        if (historyPoints.length < 1) return;

        const last = historyPoints[historyPoints.length - 1];
        const bottom = plot.y + plot.height;

        ctx.save();

        // Aire sous la courbe
        const fill = ctx.createLinearGradient(0, plot.y, 0, bottom);
        fill.addColorStop(0, 'rgba(34, 211, 238, 0.28)');
        fill.addColorStop(1, 'rgba(34, 211, 238, 0)');
        ctx.beginPath();
        traceHistory();
        ctx.lineTo(timeToX(last.time), bottom);
        ctx.lineTo(timeToX(historyPoints[0].time), bottom);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();

        // Trait lumineux (halo + cœur)
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        traceHistory();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
        ctx.lineWidth = 8;
        ctx.shadowColor = COLORS.line;
        ctx.shadowBlur = 18;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#a5f3fc';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.restore();
    }

    function drawNowLine(plot) {
        const x = timeToX(elapsedTime);
        ctx.save();
        const g = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.height);
        g.addColorStop(0, 'rgba(163, 230, 53, 0)');
        g.addColorStop(1, 'rgba(163, 230, 53, 0.22)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, plot.y);
        ctx.lineTo(x, plot.y + plot.height);
        ctx.stroke();
        ctx.restore();
    }

    function drawBugs() {
        for (let i = 0; i < bugs.length; i++) {
            const bug = bugs[i];
            if (bug.resolved) continue;

            const cx = timeToX(bug.time);
            const baseY = pointsToY(bug.targetPoints);
            const age = clock - (bug.bornAt || 0);
            // Apparition avec léger rebond (easeOutBack)
            const p1 = Math.min(1, age / 0.35) - 1;
            const scale = Math.max(0.01, 1 + 2.7 * p1 * p1 * p1 + 1.7 * p1 * p1);
            const bob = bug.cleared ? 0 : Math.sin(clock * 6 + bug.time) * 1.5;
            const cy = baseY - CONFIG.BUG_HEIGHT / 2 + bob;

            ctx.save();
            ctx.globalAlpha = bug.cleared ? 0.3 : 1;

            // Ombre au sol
            ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
            ctx.beginPath();
            ctx.ellipse(cx, baseY + 1, 10, 2.5, 0, 0, Math.PI * 2);
            ctx.fill();

            // Onde d'alerte
            if (!bug.cleared) {
                const ring = (clock * 1.2) % 1;
                ctx.strokeStyle = 'rgba(251, 113, 133,' + (0.5 * (1 - ring)) + ')';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(cx, cy, 12 + ring * 16, 0, Math.PI * 2);
                ctx.stroke();
            }

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);

            // Pattes animées
            ctx.strokeStyle = bug.cleared ? '#64748b' : '#fda4af';
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            const wiggle = Math.sin(clock * 18) * 2;
            for (let k = -1; k <= 1; k++) {
                const ly = k * 4;
                const w = (k % 2 === 0 ? wiggle : -wiggle);
                ctx.beginPath();
                ctx.moveTo(-6, ly);
                ctx.lineTo(-11, ly + 2 + w);
                ctx.moveTo(6, ly);
                ctx.lineTo(11, ly + 2 - w);
                ctx.stroke();
            }

            // Antennes
            ctx.beginPath();
            ctx.moveTo(-3, -8);
            ctx.quadraticCurveTo(-6, -14, -9 + wiggle * 0.5, -15);
            ctx.moveTo(3, -8);
            ctx.quadraticCurveTo(6, -14, 9 - wiggle * 0.5, -15);
            ctx.stroke();

            // Corps
            const body = ctx.createLinearGradient(0, -9, 0, 9);
            body.addColorStop(0, bug.cleared ? '#94a3b8' : '#fb7185');
            body.addColorStop(1, bug.cleared ? '#475569' : COLORS.bugDark);
            ctx.fillStyle = body;
            if (!bug.cleared) {
                ctx.shadowColor = COLORS.bug;
                ctx.shadowBlur = 14;
            }
            ctx.beginPath();
            ctx.ellipse(0, 1, 7.5, 9, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;

            // Tête
            ctx.fillStyle = bug.cleared ? '#334155' : '#4c0519';
            ctx.beginPath();
            ctx.arc(0, -7, 4.5, 0, Math.PI * 2);
            ctx.fill();

            // Ligne des élytres + yeux
            ctx.strokeStyle = 'rgba(76, 5, 25, 0.7)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, -3);
            ctx.lineTo(0, 9);
            ctx.stroke();

            ctx.fillStyle = '#fff1f2';
            ctx.fillRect(-2.5, -8.5, 1.6, 1.6);
            ctx.fillRect(1, -8.5, 1.6, 1.6);

            ctx.restore();

            // Étiquette « BUG »
            if (!bug.cleared) {
                ctx.translate(cx, cy);
                ctx.font = '800 9px ' + FONT_MONO;
                const label = 'BUG';
                const lw = ctx.measureText(label).width + 10;
                roundRectPath(ctx, -lw / 2, -34, lw, 14, 7);
                ctx.fillStyle = 'rgba(244, 63, 94, 0.9)';
                ctx.fill();
                ctx.fillStyle = '#fff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, 0, -26.5);
            }

            ctx.restore();
        }
    }

    function drawTrail() {
        ctx.save();
        for (let i = 0; i < trail.length - 1; i++) {
            const t = trail[i];
            if (!t.air) continue;
            const k = i / trail.length;
            const s = CONFIG.PLAYER_WIDTH * (0.4 + 0.6 * k);
            ctx.globalAlpha = 0.25 * k;
            ctx.fillStyle = COLORS.player;
            roundRectPath(ctx, t.x - s / 2, t.y - CONFIG.PLAYER_HEIGHT / 2 - s / 2, s, s, 5);
            ctx.fill();
        }
        ctx.restore();
    }

    function drawParticles() {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function drawPlayer() {
        const foot = getPlayerFoot();
        const W = CONFIG.PLAYER_WIDTH;
        const H = CONFIG.PLAYER_HEIGHT;

        // Étirement en l'air, écrasement à l'atterrissage
        let sx = 1;
        let sy = 1;
        if (jumpOffsetY < 0) {
            const stretch = Math.min(0.25, Math.abs(jumpVelocityY) / 2000);
            sy = 1 + stretch;
            sx = 1 - stretch * 0.6;
        } else if (landSquash > 0) {
            sy = 1 - 0.25 * landSquash;
            sx = 1 + 0.2 * landSquash;
        } else {
            // Petit rebond de course
            sy = 1 + Math.sin(clock * 22) * 0.04;
            sx = 1 - Math.sin(clock * 22) * 0.03;
        }

        ctx.save();

        // Ombre projetée sur la courbe
        const groundY = pointsToY(remainingPoints);
        const h = Math.min(1, -jumpOffsetY / 120);
        ctx.fillStyle = 'rgba(0, 0, 0,' + (0.4 - h * 0.25) + ')';
        ctx.beginPath();
        ctx.ellipse(foot.x, groundY + 2, 12 * (1 - h * 0.5), 3, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.translate(foot.x, foot.y);
        ctx.scale(sx, sy);

        // Corps
        const body = ctx.createLinearGradient(0, -H, 0, 0);
        body.addColorStop(0, '#d9f99d');
        body.addColorStop(0.5, COLORS.player);
        body.addColorStop(1, '#65a30d');
        ctx.shadowColor = COLORS.player;
        ctx.shadowBlur = 18;
        roundRectPath(ctx, -W / 2, -H, W, H, 7);
        ctx.fillStyle = body;
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Reflet
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        roundRectPath(ctx, -W / 2 + 4, -H + 3, W - 12, 4, 2);
        ctx.fill();

        // Visière / yeux (regardent vers l'avant, clignent)
        ctx.fillStyle = '#1a2e05';
        roundRectPath(ctx, -2, -H + 8, 12, 8, 3);
        ctx.fill();
        const blink = (clock % 3.2) < 0.12 ? 0.2 : 1;
        ctx.fillStyle = '#ecfccb';
        ctx.fillRect(1, -H + 10 + (1 - blink) * 1.5, 2.5, 3.5 * blink);
        ctx.fillRect(6, -H + 10 + (1 - blink) * 1.5, 2.5, 3.5 * blink);

        ctx.restore();
    }

    function drawFloaters() {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < floaters.length; i++) {
            const f = floaters[i];
            const k = f.life / f.maxLife;
            const pop = k > 0.85 ? 1 + (k - 0.85) * 3 : 1;
            ctx.globalAlpha = Math.min(1, k * 1.6);
            ctx.font = '800 ' + Math.round(f.size * pop) + 'px ' + FONT_MONO;
            ctx.shadowColor = f.color;
            ctx.shadowBlur = 12;
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(5, 8, 22, 0.8)';
            ctx.strokeText(f.text, f.x, f.y);
            ctx.fillStyle = f.color;
            ctx.fillText(f.text, f.x, f.y);
        }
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

        // Réinitialisation des effets
        particles = [];
        floaters = [];
        trail = [];
        shakeTime = 0;
        flash.alpha = 0;
        landSquash = 0;

        isRunning = true;
        isPaused = false;

        scheduleNextBug();
        canvas.focus();

        floatText(timeToX(0) + 110, pointsToY(CONFIG.INITIAL_POINTS) + 30, 'GO !', COLORS.player, 26);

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
