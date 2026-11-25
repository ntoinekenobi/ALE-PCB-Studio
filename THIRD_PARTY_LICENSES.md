# Licences et redistribution — ALP-0B

> État P1 : ALP-0B validée et préservée au tag `alp-0b-validated`. Les dépendances et licences tierces sont inchangées. La livraison suivante est documentée dans [P1_VALIDATION_REPORT.md](P1_VALIDATION_REPORT.md).


Inventaire du 24 novembre 2026, basé sur les fichiers réellement incorporés et le lockfile. Les textes complets sont livrés dans [THIRD_PARTY_NOTICES.txt](public/licenses/THIRD_PARTY_NOTICES.txt), recopiés dans `dist/licenses/` lors du build et accessibles depuis le prototype. Ce document décrit la stratégie de conservation des notices ; les textes des licences restent la référence.

## Modules livrés avec le prototype

| Module / version | Licence vérifiée | Attribution et obligations appliquées |
| --- | --- | --- |
| PCB TraceMill, commit `a0cfd4cc2cec5a5316cdf85a7cbe6c05797f6a34` | MIT | Copyright 2026 TraceMill contributors ; conserver copyright, permission et exclusion de garantie avec les copies/parties substantielles |
| clipper2-ts 2.0.1-19 | Boost Software License 1.0, identifiant `BSL-1.0` | Sources : Angus Johnson 2010–2025, certains fichiers 2010–2024 ; port TypeScript attribué à Jeremy Tribby par les métadonnées. Conserver copyrights et licence complète |
| delaunator 5.0.1 | ISC | Copyright 2021 Mapbox ; conserver copyright et permission dans les copies |
| robust-predicates 3.0.3 | Unlicense | Package de Vladimir Agafonkin ; texte de dédicace et exclusion de garantie conservé |
| react 19.3.1 | MIT | Copyright Meta Platforms, Inc. and affiliates ; texte complet conservé |
| react-dom 19.3.1 | MIT | Même titulaire et conservation MIT |
| scheduler 0.28.0 | MIT | Dépendance transitive React DOM ; texte complet conservé |

Les en-têtes copyright originaux de `clipper2-ts/src/*.ts` sont ajoutés intégralement à la notice consolidée, en plus de son fichier LICENSE. Le [texte Boost officiel](https://www.boost.org/LICENSE_1_0.txt) prévoit une exception pour certaines distributions uniquement sous forme de code objet ; ALE conserve les notices aussi dans son bundle JavaScript distribué, sans s’appuyer sur cette exception.

Le dépôt Clipper2 contient également un [LICENSE_THIRD_PARTY](https://github.com/countertype/clipper2-ts/blob/main/LICENSE_THIRD_PARTY) concernant les données `bench/data/*.dat` issues de Poly2Tri sous BSD à trois clauses. Ces données de benchmark **ne sont pas incorporées** à ALE ni livrées par le package npm installé. Notre corpus est synthétique et créé par `scripts/generate-fixtures.py`. Si ces données sont reprises ultérieurement, ajouter la licence et les attributions correspondantes.

La licence MIT de TraceMill est conservée à côté de ses 26 fichiers sous [src/vendor/tracemill/LICENSE](src/vendor/tracemill/LICENSE). Leur provenance et leurs empreintes sont dans [UPSTREAM.json](src/vendor/tracemill/UPSTREAM.json). Les sources vendor sont inchangées ; l’adaptation est dans des fichiers ALE séparés. Aucune obligation de licence GPL provenant de pcb2gcode, FlatCAM, Candle, bCNC ou UGS n’est introduite : leur code n’est pas repris.

## Dépendances de développement

Le lockfile fixe également les versions transitives et leurs intégrités. [dependency-licenses.json](reports/dependency-licenses.json) inventorie les entrées résolues, y compris outils de build, dépendances de test et binaires optionnels de plateformes. Ce catalogue n’est pas une affirmation que chaque paquet optionnel est installé ou livré dans le bundle navigateur.

Les outils directs comprennent TypeScript (Apache-2.0), Playwright (Apache-2.0), Vite, son plugin React, Vitest, tsx et les paquets de types (MIT selon les métadonnées verrouillées). Ils servent au développement et ne sont pas des dépendances applicatives à charger depuis Internet. Leurs copies conservent leurs propres LICENSE/NOTICE dans `node_modules`. Une redistribution de l’outillage complet ou d’un navigateur nécessite de conserver également ses notices et d’examiner ses dépendances ; la livraison statique prévue porte sur `dist/`, pas sur `node_modules` ou Chrome.

Les paquets d’exécution et leurs licences sont contrôlés par `npm run licenses`, qui échoue si un texte de licence attendu manque. Le script conserve tous les fichiers LICENSE/COPYING trouvés à la racine de chaque paquet listé et les en-têtes Clipper. **Toute nouvelle dépendance d’exécution doit être ajoutée à cette liste et auditée**, y compris ses dépendances transitives. La collecte actuelle est explicite et ne doit pas être présentée comme un détecteur universel de licences cachées.

## Statut du code original ALE

L’utilisateur a validé l’architecture et la qualification, sans choisir explicitement une licence pour le code original. Le package est donc `private: true`, `license: UNLICENSED`. Cela ne change pas les droits attachés aux sources tierces. MIT reste une proposition possible pour ALE ; aucun fichier LICENSE global n’a été ajouté sans choix explicite.

Le développement et la qualification locale demandés ont été menés ; ce choix n’est pas un blocage technique. Avant une distribution publique du code original, choisir sa licence. Conserver ensuite les notices tierces même si ALE adopte MIT. Ne pas présenter la totalité des sources comme appartenant exclusivement à ALE.

## Checklist de redistribution du build retenu

1. Produire `dist/` avec `npm run build`, qui reconstruit les notices.
2. Livrer `dist/licenses/THIRD_PARTY_NOTICES.txt` et garder son lien visible dans l’application.
3. Pour les sources : livrer LICENSE TraceMill, UPSTREAM.json, notices et lockfile avec les modules incorporés.
4. Pour une modification : conserver les attributions et documenter la nouvelle révision/les correctifs ; relancer l’inventaire.
5. Ne pas inclure par inadvertance benchmarks tiers, application Electron complète ou dépendances non examinées.

Sources de contrôle : fichiers LICENSE présents dans le clone TraceMill au commit épinglé ; fichiers LICENSE et en-têtes présents dans les paquets npm verrouillés ; [dépôt officiel Clipper2 TS](https://github.com/countertype/clipper2-ts) et texte Boost cité ci-dessus. Les constats locaux sont plus précis que la simple étiquette de licence affichée sur une page GitHub.
