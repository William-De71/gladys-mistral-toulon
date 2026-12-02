# Mistral Toulon

## Présentation

Cette intégration amène le **réseau Mistral** dans Gladys : les bus, les bateaux-bus de la rade et le téléphérique du Faron de la Métropole Toulon Provence Méditerranée. Elle donne les **prochains départs, corrigés en temps réel, avec leur retard**, aux arrêts que vous choisissez (trois dans le formulaire, jusqu’à 10 de plus avec un bouton), filtrés par ligne et par direction. Elle suit aussi le **trafic** de six lignes au plus (normal, info trafic, perturbé, très perturbé), d’après les alertes de Mistral : déviations, arrêts non desservis, travaux, horaires exceptionnels. Chaque arrêt et chaque ligne devient un appareil à afficher sur un tableau de bord et à utiliser dans des scènes.

Les données viennent de l’**open data officiel du réseau Mistral**, publié sur `transport.data.gouv.fr` sous Licence Ouverte 2.0 (Etalab) : ni compte ni clé. Les **horaires** (GTFS) sont téléchargés une fois par jour s’ils ont changé, et gardés par l’intégration. Le **temps réel** (GTFS-RT) de tout le réseau est lu en **une seule requête pour tous les arrêts suivis**, chaque minute par défaut (toutes les 10 minutes quand aucun arrêt n’annonce rien dans la demi-heure, la nuit). Les alertes sont lues toutes les 5 minutes.

Un départ est **suivi en temps réel** peu avant de quitter son terminus : son heure estimée et son retard sont donnés. Avant, ce sont les **horaires théoriques**, marqués « (théorique) ». Les **courses supprimées** et les **arrêts non desservis** (déviations) sont signalés.

C’est une intégration **cloud** : elle contacte `www.data.gouv.fr` / `static.data.gouv.fr` (horaires), `feed-rdtpm-toulon.ratpdev.com` (temps réel) et `notify.ratpdev.com` (alertes), les serveurs de RATP Dev, l’exploitant du réseau. Rien d’autre ne quitte votre réseau.

## Prérequis

- Gladys Assistant 5.3.0 ou plus récent.
- Rien d’autre : l’open data de Mistral ne demande ni compte ni clé.

## Configuration

| Champ                 | Quoi saisir                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Arrêt 1, 2, 3         | Le nom de l’arrêt tel qu’écrit dessus (« Liberté », « Ponton Toulon ») ou l’identifiant d’un quai (« TOLIBN »).      |
| Ligne                 | Seulement cette ligne : « 1 », « U », « 8M » ou « bateau 8 ». Vide : toutes les lignes de l’arrêt.                   |
| Direction             | Seulement les destinations qui contiennent ces mots : « Coupiane », « La Seyne \| Sablettes ». Vide : les deux sens. |
| Lignes suivies        | Les lignes dont vous suivez le trafic, six au plus : « 1, 8M, 28M, T ».                                              |
| Lecture du temps réel | Toutes les 30 secondes, chaque minute, toutes les 2 minutes ou toutes les 5 minutes.                                 |
| Langue des textes     | Noms des appareils, résumés et sorties des scènes. Les noms d’arrêts et les messages trafic restent en français.     |

Un arrêt réunit les quais d’un même nom au même endroit : « Liberté » donne les deux sens des lignes qui y passent. Si le même nom existe à deux endroits (« Gendarmerie », « St Martin »), cela fait deux arrêts : saisissez alors l’identifiant d’un de ses quais. Le bouton **Chercher un arrêt** donne les arrêts qui contiennent quelques mots, avec les identifiants de leurs quais et leurs lignes (« Ponton Toulon [TOPTOS] → 8M, 18M, 28M »). Quelques mots suffisent quand un seul arrêt les contient. Les bateaux partent des pontons : « Ponton Toulon », « Ponton Seyne », « Ponton Sablettes »… **Tester la connexion** redemande les horaires et lit aussitôt chaque arrêt et chaque ligne.

Une ligne s’écrit comme sur le véhicule : « 1 », « U », « 11B », « 70 »… Les bateaux-bus s’écrivent « 8M », « 18M », « 28M » (« bateau 8 » marche aussi), le téléphérique « T » (« téléphérique » ou « Faron » marchent aussi). Les circuits scolaires (« HY09 », « TL10 »…) sont gardés.

Plus d’arrêts que les trois du formulaire (domicile, travail, école…) : **Ajouter un arrêt** prend les trois mêmes champs — arrêt, ligne, direction — et suit jusqu’à 10 arrêts de plus. **Lister les arrêts** montre tous les arrêts suivis, numérotés ; **Retirer un arrêt** prend ce numéro (ou le nom). Les arrêts ajoutés sont gardés dans la configuration de Gladys, donc dans ses sauvegardes.

## Utilisation

### Appareils

Dans l’onglet **Découvrir**, créez les appareils voulus :

- **Mistral \<arrêt\>** : le prochain départ en texte (« 1 → Coupiane · 3 min (+2 min de retard) »), l’attente du prochain départ et du suivant (minutes), et le retard du prochain (minutes, publié seulement quand il est suivi en temps réel) ;
- **Mistral ligne 1**, **Mistral bateau-bus 8M**, **Mistral téléphérique**… : le trafic en texte (« Trafic perturbé : Du 30/11 au 03/12 : Travaux Pont de la Clue à La Garde ») et le nombre de messages trafic en cours.

La nuit, sans départ dans les trois heures, l’appareil donne le premier départ du matin.

### Trafic

Mistral publie des **alertes** : un titre, un texte, les lignes concernées et leurs périodes. L’état d’une ligne vient de sa plus forte alerte en cours : **très perturbé** pour une interruption ou une fermeture (la fermeture annuelle du téléphérique), **perturbé** pour une déviation, des arrêts non desservis ou des retards, **info trafic** sinon (nouvel arrêt, horaires exceptionnels) ; **normal** sans alerte. Une alerte qui commence dans les trois jours est affichée « à venir ». Les périodes sont celles que Mistral publie : une alerte « les mardis, vendredis et samedis matin » compte sur toute sa durée.

### Widgets du tableau de bord

![Le widget des départs Mistral à Liberté et le widget du trafic Mistral des bateaux-bus et de lignes de bus (illustration générée, pas une capture d’écran)](https://raw.githubusercontent.com/William-De71/gladys-mistral-toulon/main/docs/assets/widgets.fr.png)

- **Départs Mistral** : les prochains départs d’un arrêt, en compact. Une ligne par ligne et destination, avec ses deux prochains départs, chacun avec son unité (« 2 min · 17 min » ; l’heure au-delà d’une heure d’attente : « 23:55 · 00:05 »). Un départ d’un autre jour donne son jour (« demain 05:30 ») et s’affiche alors seul. Les courses supprimées dans l’heure et les arrêts non desservis sont affichés (« 7 min · supprimé 22:58 · 22 min ») et passent la ligne en orange, comme un retard de 5 minutes ou plus. Quand une ligne est trop longue, le départ d’après part en premier, puis les suppressions : le prochain départ reste toujours. Le réglage **Trajets affichés** fixe le nombre de lignes. Choisissez un arrêt suivi, ou saisissez n’importe quel arrêt (et une ligne) dans les réglages du widget. Avec **Plusieurs arrêts**, un widget montre plusieurs appareils d’arrêt : ceux d’un même arrêt sont réunis sous son nom ; pour des arrêts différents, chaque arrêt commence par une ligne à son nom.
- **Trafic Mistral** : l’état de chaque ligne, puis les alertes en cours et celles des trois prochains jours, avec leur période. Touchez une carte pour le texte complet. Les lignes suivies, celles saisies dans les réglages, ou les trois bateaux-bus si vous n’en suivez aucune.

### Scènes

Déclencheurs, une fois par changement (la première lecture sert seulement de référence) :

- **Mistral : départ bientôt** : un départ d’un arrêt suivi part dans 2, 3, 5, 10, 15 ou 20 minutes, compté sur son estimation en temps réel.
- **Mistral : départ supprimé** : une course de l’heure à venir d’un arrêt suivi est supprimée, ou ne dessert pas l’arrêt.
- **Mistral : ligne perturbée** : une ligne suivie devient perturbée ou très perturbée.
- **Mistral : fin de perturbation** : plus aucune perturbation en cours sur la ligne.
- **Mistral : nouveau message trafic** : Mistral publie une alerte sur une ligne suivie, en cours ou à venir.

Chacun donne une phrase toute prête, `{{triggerEvent.data.summary}}`, et ses valeurs (ligne, destination, heure, retard, titre, texte, début et fin…). Les actions **Mistral : prochains départs** et **Mistral : trafic d’une ligne** renvoient le même genre de valeurs, à mettre dans un message ou à tester dans une condition.

Exemples :

- Quand le bateau-bus 8M vers La Seyne part du Ponton Toulon dans 10 minutes → passer la lampe de l’entrée en vert.
- Quand un départ de votre arrêt est supprimé, ou que la ligne 1 est déviée → envoyer le résumé sur votre téléphone avant de partir.
- Chaque jour de semaine à 7 h 30 → lire les prochains départs de votre arrêt et les faire annoncer par l’enceinte de la cuisine.

### Transport

Cloud uniquement : les données viennent d’internet. Les horaires une fois par jour, le temps réel de tout le réseau en une requête, les alertes toutes les 5 minutes.

## Dépannage

- **« Inconnu ou ambigu »** : utilisez **Chercher un arrêt**, puis copiez le nom exact ou un identifiant de quai (un nom présent à deux endroits demande un identifiant de quai) ; pour une ligne, son nom comme sur le véhicule (« 1 », « U », « 8M »).
- **« (théorique) » après un départ** : la course n’est pas encore suivie en temps réel, ou Mistral ne la suit pas (le téléphérique, certains circuits scolaires) ; l’heure est celle des horaires.
- **Aucun départ dans la direction saisie** : les destinations sont celles écrites sur les véhicules (« Coupiane », « Esp. Marine-Seyne », « Gare Routière Toulon ») ; videz la direction pour toutes les voir.
- **« L’open data du réseau Mistral ne répond pas »** : l’intégration réessaie à chaque lecture ; en attendant, les départs viennent des horaires gardés.
- **Pour signaler un problème** : appuyez sur **Diagnostic**, puis copiez les lignes commençant par « Mistral diagnostic » de l’onglet Journaux dans une issue GitHub ou une réponse sur le forum, avec les versions de Gladys et de l’intégration.
