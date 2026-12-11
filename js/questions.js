(function () {
    'use strict';

    window.BR = window.BR || {};

    window.BR.questions = [
        {
            notion: 'Scrum — rôles',
            question: 'Dans Scrum, quelle responsabilité appartient au Product Owner ?',
            choix: [
                'Maximiser la valeur du produit et ordonner le Product Backlog',
                'Attribuer les tâches quotidiennes à chaque développeur',
                'Valider seul la Definition of Done de chaque équipe',
                'Animer obligatoirement toutes les réunions de l’équipe'
            ],
            bonne: 0,
            explication: 'Le Product Owner est responsable de maximiser la valeur du produit et de gérer efficacement le Product Backlog.'
        },
        {
            notion: 'Scrum — événements',
            question: 'Quel est l’objectif principal du Sprint Review ?',
            choix: [
                'Évaluer les personnes selon leur performance individuelle',
                'Inspecter le résultat du Sprint avec les parties prenantes et adapter la suite',
                'Répartir toutes les tâches du prochain Sprint',
                'Remplacer la rétrospective si le Sprint est en retard'
            ],
            bonne: 1,
            explication: 'La Sprint Review sert à inspecter l’incrément et à discuter des adaptations futures avec les parties prenantes.'
        },
        {
            notion: 'Scrum — artefacts',
            question: 'Quel artefact rend visible le travail sélectionné pour le Sprint ainsi que le plan pour le réaliser ?',
            choix: [
                'Le Product Backlog',
                'Le Sprint Backlog',
                'L’incrément',
                'Le registre des risques'
            ],
            bonne: 1,
            explication: 'Le Sprint Backlog réunit l’objectif de Sprint, les éléments sélectionnés et le plan d’action de l’équipe.'
        },
        {
            notion: 'Definition of Done',
            question: 'À quoi sert principalement la Definition of Done (DoD) ?',
            choix: [
                'À préciser les conditions de qualité communes pour qu’un incrément soit considéré comme terminé',
                'À lister les tâches que le Product Owner doit faire avant la revue',
                'À fixer le nombre maximal de points d’effort par story',
                'À remplacer les critères d’acceptation de chaque élément'
            ],
            bonne: 0,
            explication: 'La DoD est un engagement de qualité commun qui décrit l’état requis pour qu’un incrément soit considéré comme terminé.'
        },
        {
            notion: 'User stories — INVEST',
            question: 'Dans l’acronyme INVEST, que signifie le « I » ?',
            choix: [
                'Indépendante',
                'Immédiate',
                'Estimée en heures',
                'Intégrée à la Definition of Done'
            ],
            bonne: 0,
            explication: 'Une bonne user story est notamment indépendante des autres, afin de faciliter sa priorisation et son développement.'
        },
        {
            notion: 'Critères d’acceptation — Given / When / Then',
            question: 'Dans un critère d’acceptation Given / When / Then, que décrit « Then » ?',
            choix: [
                'Le contexte initial',
                'L’action ou l’événement déclencheur',
                'Le résultat attendu après l’action',
                'L’estimation de l’effort nécessaire'
            ],
            bonne: 2,
            explication: '« Then » décrit le résultat observable attendu lorsque l’action (« When ») est effectuée dans le contexte (« Given »).'
        },
        {
            notion: 'Story mapping et MVP',
            question: 'Comment un story map aide-t-il à définir un MVP ?',
            choix: [
                'En plaçant toutes les fonctionnalités imaginées dans la première livraison',
                'En organisant les activités et stories pour choisir un parcours minimal apportant déjà de la valeur',
                'En remplaçant le Product Backlog par un planning détaillé à long terme',
                'En sélectionnant uniquement les fonctionnalités les moins coûteuses'
            ],
            bonne: 1,
            explication: 'Le story mapping visualise le parcours utilisateur et aide à sélectionner une tranche minimale mais utile du produit.'
        },
        {
            notion: 'Priorisation — MoSCoW',
            question: 'Dans MoSCoW, que désigne « Should have » ?',
            choix: [
                'Une exigence essentielle sans laquelle la livraison ne peut pas fonctionner',
                'Une exigence importante, mais pas indispensable à cette livraison',
                'Une exigence explicitement exclue de toute version future',
                'Une idée à réaliser uniquement si elle est gratuite'
            ],
            bonne: 1,
            explication: '« Should have » représente un besoin important, mais qui peut être différé si les contraintes de la livraison l’exigent.'
        },
        {
            notion: 'Modèle de Kano',
            question: 'Selon le modèle de Kano, que provoque généralement l’absence d’un besoin « basique » ?',
            choix: [
                'Peu d’insatisfaction, car ce besoin est une surprise',
                'Une forte insatisfaction, même si sa présence n’émerveille pas les utilisateurs',
                'Une hausse automatique de la satisfaction',
                'Aucun effet tant que les besoins attractifs sont présents'
            ],
            bonne: 1,
            explication: 'Les besoins basiques sont attendus : leur présence est peu remarquée, mais leur absence déçoit fortement.'
        },
        {
            notion: 'Vélocité et burndown',
            question: 'Quelle interprétation de la vélocité d’une équipe Scrum est la plus appropriée ?',
            choix: [
                'Une garantie du nombre de points qui sera livré à chaque Sprint',
                'Une mesure historique utile à la prévision, à interpréter pour la même équipe et dans son contexte',
                'Un objectif de productivité à augmenter d’un Sprint à l’autre',
                'Une comparaison fiable entre toutes les équipes d’une organisation'
            ],
            bonne: 1,
            explication: 'La vélocité est une observation passée utile à la prévision de l’équipe ; ce n’est ni une garantie ni un outil de classement.'
        },
        {
            notion: 'Parties prenantes — pouvoir / intérêt',
            question: 'Dans une matrice pouvoir / intérêt, quelle approche convient généralement à une partie prenante ayant beaucoup de pouvoir et beaucoup d’intérêt ?',
            choix: [
                'La surveiller avec un minimum d’effort',
                'La tenir informée uniquement en fin de projet',
                'La gérer de près et communiquer régulièrement avec elle',
                'L’ignorer jusqu’à ce qu’elle formule une demande'
            ],
            bonne: 2,
            explication: 'Une partie prenante à fort pouvoir et fort intérêt doit être gérée de près, car elle peut influencer fortement le projet et suit ses résultats.'
        },
        {
            notion: 'RACI et DACI',
            question: 'Dans une matrice RACI, que signifie « A » (Accountable) ?',
            choix: [
                'La personne qui réalise concrètement le travail',
                'La personne qui porte la responsabilité finale et valide le résultat',
                'Toute personne à informer après la décision',
                'Un expert consulté ponctuellement, sans responsabilité finale'
            ],
            bonne: 1,
            explication: '« Accountable » désigne la personne qui rend compte du résultat et en assume la responsabilité finale ; chaque activité devrait avoir un responsable clairement identifié.'
        },
        {
            notion: 'Gestion des risques',
            question: 'Comment une équipe peut-elle prioriser simplement les risques dans son registre ?',
            choix: [
                'En multipliant leur probabilité par leur impact',
                'En les classant uniquement par date de découverte',
                'En additionnant le nombre de tâches du projet',
                'En traitant d’abord le risque le plus facile à expliquer'
            ],
            bonne: 0,
            explication: 'Une estimation probabilité × impact aide à comparer et prioriser les risques, puis à choisir une réponse adaptée : éviter, réduire, transférer ou accepter.'
        },
        {
            notion: 'Stratégies de réponse aux risques',
            question: 'Une équipe confie contractuellement à un assureur la prise en charge financière d’un risque. Quelle stratégie applique-t-elle ?',
            choix: [
                'Éviter',
                'Réduire',
                'Transférer',
                'Accepter'
            ],
            bonne: 2,
            explication: 'Le transfert partage ou attribue la conséquence du risque à une autre partie, par exemple au moyen d’une assurance ou d’un contrat.'
        },
        {
            notion: 'Gestion des obstacles en Sprint',
            question: 'Un développeur signale un obstacle qui bloque une story pendant le Sprint. Quelle est la meilleure réaction de l’équipe ?',
            choix: [
                'Attendre la Sprint Review pour en parler',
                'Le rendre visible et collaborer rapidement pour le lever, en adaptant le plan si nécessaire',
                'Retirer silencieusement la story du Sprint Backlog',
                'Demander au Scrum Master de réaliser lui-même toute la story'
            ],
            bonne: 1,
            explication: 'Les obstacles doivent être rendus visibles et traités rapidement avec l’équipe ; le Scrum Master aide à provoquer leur levée sans se substituer à l’équipe.'
        }
    ];
})();
