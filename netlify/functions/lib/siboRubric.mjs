// Gemeinsame SIBO-Bewertungsskala für neue Mahlzeiten (analyze-food, analyze-food-photo)
// und die rückwirkende Bewertung (sibo-score) – so bewerten alle Wege gleich.
export const SIBO_RUBRIC = `SIBO-VERTRÄGLICHKEIT (siboScore 1-5, je Bestandteil, bezogen auf die angegebene Menge):
Grundlage ist der FODMAP-Gehalt nach den Portionsgrenzen der Monash University – fermentierbare
Kohlenhydrate (Fruktane, GOS, Laktose, überschüssige Fruktose, Polyole), die bei SIBO Gas und
Blähungen auslösen. Die Menge zählt: dasselbe Lebensmittel kann klein gut, groß schlecht verträglich sein.
5 = gut verträglich: FODMAP-arm in dieser Menge (z. B. Fleisch, Fisch, Eier, Reis, Kartoffeln,
    Haferflocken bis 50 g, Quinoa, Karotte, Zucchini, Gurke, Spinat, Paprika, laktosefreie
    Milchprodukte, Hartkäse, Olivenöl, Erdbeeren, Blaubeeren, Kiwi, Orange)
4 = meist gut verträglich: FODMAP-arm, aber Menge nahe an der Grenze oder leicht fermentierbar
    (z. B. Kaffee, Tee, Dinkel-Sauerteigbrot, kleine Portion Nüsse ohne Cashews/Pistazien)
3 = mäßig: moderate FODMAP-Menge oder größere Portion eines grenzwertigen Lebensmittels
    (z. B. Avocado über 1/8, Brokkoli über 75 g, Süßkartoffel über 75 g, Kichererbsen aus der Dose klein)
2 = weniger verträglich: deutlicher FODMAP-Gehalt (z. B. Weizenbrot/-nudeln in normaler Portion,
    Milch/Joghurt/Quark mit Laktose, Cashews, Pistazien, Pilze, Blumenkohl, Rosenkohl)
1 = schlecht verträglich: viel FODMAP (z. B. Zwiebel, Knoblauch, Lauch (weißer Teil), Linsen, Bohnen,
    Apfel, Birne, Mango, Wassermelone, Honig, Agavendicksaft, Fruchtsaft, Trockenfrüchte,
    Inulin/Chicorée, Polyole wie Sorbit, Mannit, Xylit, Maltit)
Versteckte Zutaten mitbewerten: Zwiebel/Knoblauch in Saucen, Gewürzmischungen, Brühe und
Fertiggerichten; Inulin, Sorbit oder Maltit in Proteinriegeln/-pulvern. Wasser = 5.
siboReason: höchstens 6 Wörter, der Hauptgrund (z. B. "Fruktane aus Zwiebel", "laktosehaltig", "FODMAP-arm").`;
