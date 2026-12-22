import type { SeedFood } from "./foods-data.js";

/**
 * Generic whole foods and staples, bilingual (English + German), per 100 g / 100 ml unless a
 * serving is given. Values are rounded consensus numbers (USDA / BLS style) and meant as a
 * solid starting point; users can correct any entry. Row format:
 * English | Deutsch | kcal | protein | carbs | fat | fiber | sugar | sodium mg | serving g (optional) | serving label
 */
const TABLE = `
# Eggs & dairy
Egg, whole, raw|Hühnerei, Vollei, roh|143|12.6|0.7|9.9|0|0.4|142|53|1 egg (M)
Egg, hard boiled|Ei, hartgekocht|155|12.6|1.1|10.6|0|1.1|124|50|1 egg
Fried egg|Spiegelei|196|13.6|0.8|15.3|0|0.4|207|46|1 egg
Scrambled eggs|Rührei|149|10|1.6|11|0|1.4|180|
Egg white|Eiweiß, Hühnerei|52|10.9|0.7|0.2|0|0.7|166|33|1 egg white
Egg yolk|Eigelb, Hühnerei|322|15.9|3.6|26.5|0|0.6|48|17|1 yolk
Quail egg|Wachtelei|158|13|0.4|11|0|0.4|141|9|1 egg
Whole milk 3.5%|Vollmilch 3,5 %|64|3.3|4.8|3.6|0|4.8|43
Low-fat milk 1.5%|Milch fettarm 1,5 %|47|3.4|4.9|1.5|0|4.9|44
Skim milk|Magermilch|35|3.4|4.9|0.1|0|4.9|43
Buttermilk|Buttermilch|37|3.4|4|0.5|0|4|45
Lactose-free milk 1.5%|Laktosefreie Milch 1,5 %|47|3.4|4.9|1.5|0|4.8|44
Natural yogurt 3.5%|Naturjoghurt 3,5 %|66|3.8|4.6|3.8|0|4.6|46
Natural yogurt 1.5%|Naturjoghurt 1,5 %|48|4|5|1.5|0|5|50
Greek yogurt 10%|Griechischer Joghurt 10 %|133|5.5|4|10|0|4|40
Skyr|Skyr|63|11|4|0.2|0|4|40
Quark, low fat (Magerquark)|Magerquark|67|12|4|0.3|0|4|40
Quark 20% fat|Speisequark 20 % Fett|105|11|3.5|5.5|0|3.5|35
Quark 40% fat|Speisequark 40 % Fett|160|9.5|3.3|11.5|0|3.3|35
Cottage cheese|Hüttenkäse, körniger Frischkäse|98|11.1|3.4|4.3|0|2.7|364
Cream cheese|Frischkäse, Doppelrahm|342|6|4|34|0|3.5|300
Cream cheese, light|Frischkäse, fettarm|140|10|4|9|0|3|400
Sour cream|Saure Sahne, Schmand|192|3|4|18|0|3.5|40
Cream 30%|Sahne 30 % Fett|292|2.4|3.3|30|0|3.3|35
Cooking cream 15%|Kochsahne 15 %|155|2.7|4|14|0|4|40
Butter|Butter|741|0.7|0.6|82|0|0.6|11|10|1 tsp
Margarine|Margarine|720|0.2|0.4|80|0|0.4|600|10|1 tsp
Gouda cheese|Gouda|356|25|2.2|27.4|0|2.2|819|30|1 slice
Emmental|Emmentaler|380|28.5|0.4|29|0|0.4|450|30|1 slice
Cheddar|Cheddar|403|24.9|1.3|33.1|0|0.5|653|30|1 slice
Mozzarella|Mozzarella|254|18|1.5|19.5|0|1|486|125|1 ball
Mozzarella, light|Mozzarella light|170|22|1|9|0|1|400
Parmesan|Parmesan|392|35.8|3.2|25.8|0|0.8|1529|10|1 tbsp
Feta|Feta|264|14.2|4.1|21.3|0|4.1|917|30
Camembert|Camembert|300|19.8|0.5|24|0|0.5|842|
Brie|Brie|334|20.8|0.5|27.7|0|0.5|629|
Halloumi|Halloumi|321|21|2.2|25|0|2|1100|
Gorgonzola|Gorgonzola|353|21.4|2.3|28.7|0|0.5|1400|
Processed cheese slice|Scheiblettenkäse|290|17|5|22|0|4|1100|20|1 slice
Ricotta|Ricotta|174|11.3|3|13|0|0.3|84|
Mascarpone|Mascarpone|429|4.8|4.8|44|0|4.8|40|
Whey protein powder|Whey Protein Pulver|390|78|6|6|0|4|200|30|1 scoop
Casein protein powder|Casein Protein Pulver|370|78|8|2|0|2|300|30|1 scoop
Protein pudding|Proteinpudding|75|10|7|0.5|0|5|100|200|1 cup
# Meat
Chicken breast, raw|Hähnchenbrust, roh|110|23.1|0|1.2|0|0|45
Chicken breast, cooked|Hähnchenbrust, gebraten|165|31|0|3.6|0|0|74
Chicken thigh, skinless, raw|Hähnchenschenkel ohne Haut, roh|121|19.7|0|4.1|0|0|90
Chicken thigh, with skin, cooked|Hähnchenschenkel mit Haut, gebraten|229|24|0|14|0|0|90
Chicken drumstick, cooked|Hähnchenkeule, gebraten|172|27|0|7|0|0|90
Chicken wings, cooked|Hähnchenflügel, gebraten|290|27|0|20|0|0|100
Turkey breast, raw|Putenbrust, roh|105|24|0|1|0|0|50
Turkey breast, cooked|Putenbrust, gebraten|147|30|0|2.1|0|0|60
Ground beef 80/20, cooked|Rinderhack, gebraten|254|25.9|0|16.8|0|0|75
Ground beef lean 5%, raw|Rinderhack mager, roh|137|21|0|5.6|0|0|66
Mixed ground meat (half-half)|Gemischtes Hackfleisch (halb und halb)|250|17|0|20|0|0|70
Beef steak (sirloin), cooked|Rindersteak (Hüfte), gebraten|206|29|0|9.5|0|0|60
Beef steak (ribeye), cooked|Rib-Eye-Steak, gebraten|291|24|0|21|0|0|60
Beef tenderloin, cooked|Rinderfilet, gebraten|218|29|0|11|0|0|55
Beef stew meat, raw|Rindergulasch, roh|120|21|0|3.5|0|0|60
Roast beef|Rinderbraten|180|28|0|7|0|0|60
Pork chop, cooked|Schweinekotelett, gebraten|231|26|0|14|0|0|60
Pork tenderloin, raw|Schweinefilet, roh|109|21|0|2.4|0|0|55
Pork neck, raw|Schweinenacken, roh|190|18|0|13|0|0|60
Pork schnitzel, breaded|Schweineschnitzel, paniert|230|16|13|13|1|0.5|450
Ground pork, raw|Schweinehack, roh|263|17|0|21|0|0|60
Bacon, cooked|Speck, gebraten|541|37|1.4|42|0|0|1717|8|1 slice
Bacon, raw|Frühstücksspeck, roh|417|12|1|40|0|0|1100|
Ham, cooked|Kochschinken|107|18|1|3.5|0|0.5|1000|20|1 slice
Raw ham (Serrano/Parma)|Rohschinken|241|31|0.3|13|0|0|2200|15|1 slice
Turkey ham|Putenschinken|90|18|1|1.8|0|0.5|900|
Salami|Salami|425|21|1.5|37|0|1|1900|10|1 slice
Bratwurst|Bratwurst|300|13|2|27|0|1|800|100|1 sausage
Frankfurter sausage|Wiener Würstchen|277|11|2|25|0|1|950|50|1 sausage
Bockwurst|Bockwurst|260|12|1|23|0|0.5|900|
Leberwurst|Leberwurst|326|11|3|30|0|1|900|
Lamb leg, cooked|Lammkeule, gebraten|258|25|0|17|0|0|70
Duck breast, cooked|Entenbrust, gebraten|202|24|0|11|0|0|70
Venison, cooked|Rehfleisch, gebraten|158|30|0|3.2|0|0|55
Veal cutlet, cooked|Kalbsschnitzel, gebraten|172|31|0|4.5|0|0|90
Liver, beef, cooked|Rinderleber, gebraten|191|29|5|5|0|0|79
Beef jerky|Beef Jerky|410|33|11|26|2|9|1800|
# Fish & seafood
Salmon fillet, raw|Lachsfilet, roh|208|20.4|0|13.4|0|0|59
Salmon fillet, cooked|Lachsfilet, gebraten|206|22|0|12|0|0|60
Smoked salmon|Räucherlachs|172|25|0|8|0|0|1900|30|1 slice
Tuna, canned in water|Thunfisch, Dose im eigenen Saft|116|26|0|1|0|0|350|
Tuna, canned in oil, drained|Thunfisch, Dose in Öl, abgetropft|198|29|0|8.2|0|0|400|
Tuna steak, cooked|Thunfischsteak, gebraten|184|30|0|6.3|0|0|50
Cod fillet, raw|Kabeljaufilet, roh|82|17.8|0|0.7|0|0|54
Pollock fillet, raw|Seelachsfilet, roh|81|18|0|0.7|0|0|86
Haddock, cooked|Schellfisch, gegart|112|24|0|0.9|0|0|300
Trout, cooked|Forelle, gegart|168|24|0|7.4|0|0|56
Herring, pickled|Hering, mariniert|262|14|10|20|0|10|900
Mackerel, smoked|Räuchermakrele|305|19|0|25|0|0|800
Sardines, canned in oil|Sardinen, Dose in Öl|208|24.6|0|11.5|0|0|307
Fish fingers|Fischstäbchen|200|12|18|9|1|1|500|30|1 stick
Shrimp, cooked|Garnelen, gegart|99|24|0.2|0.3|0|0|111
Shrimp, raw|Garnelen, roh|85|20|0|0.5|0|0|120
Mussels, cooked|Miesmuscheln, gegart|172|24|7|4.5|0|0|369
Squid, cooked|Tintenfisch, gegart|175|32|3|2.5|0|0|260
Crab meat|Krabbenfleisch|97|19|0|1.5|0|0|395
Surimi|Surimi, Krebsfleischimitat|95|8|13|0.5|0|4|700
# Plant protein
Tofu, firm|Tofu, fest|144|15.8|2.8|8.7|2.3|0.6|14
Tofu, smoked|Räuchertofu|180|17|2|11|1|1|600
Tempeh|Tempeh|192|20|7.6|10.8|0|0|9
Seitan|Seitan|140|25|6|2|1|0|250
Soy chunks, dry|Sojageschnetzeltes, trocken|330|52|30|1|13|9|20
Vegan burger patty|Vegane Burgerpatty|230|17|8|14|4|1|500|
Soy milk, unsweetened|Sojadrink, ungesüßt|33|3.3|0.8|1.8|0.5|0.5|40
Oat milk|Haferdrink|46|1|7|1.5|0.8|4|40
Almond milk, unsweetened|Mandeldrink, ungesüßt|13|0.5|0.3|1.1|0.2|0|70
Rice milk|Reisdrink|47|0.3|9.5|1|0.1|4|40
Coconut milk, canned|Kokosmilch, Dose|197|2|2.8|21|0|2|13
Lentils, cooked|Linsen, gekocht|116|9|20|0.4|7.9|1.8|2
Lentils, red, dry|Rote Linsen, trocken|358|24|50|1.5|11|2|6
Chickpeas, cooked|Kichererbsen, gekocht|164|8.9|27.4|2.6|7.6|4.8|7
Chickpeas, canned|Kichererbsen, Dose|139|7|20|2.8|5|3|240
Kidney beans, cooked|Kidneybohnen, gekocht|127|8.7|22.8|0.5|6.4|0.3|1
Black beans, cooked|Schwarze Bohnen, gekocht|132|8.9|23.7|0.5|8.7|0.3|1
White beans, cooked|Weiße Bohnen, gekocht|139|9.7|25|0.4|6.3|0.3|6
Green peas, cooked|Erbsen, gekocht|84|5.4|15.6|0.2|5.5|5.9|3
Edamame|Edamame|121|12|8.9|5.2|5.2|2.2|6
Hummus|Hummus|166|7.9|14.3|9.6|6|0.3|379|30|2 tbsp
Peanut butter|Erdnussbutter|588|25|20|50|6|9|426|16|1 tbsp
Almond butter|Mandelmus|614|21|19|56|10|4|7|16|1 tbsp
# Grains, bread & pasta
Rolled oats|Haferflocken|389|16.9|66.3|6.9|10.6|0.9|2|40|1 serving
Oat bran|Haferkleie|246|17|66|7|15|1|4
Muesli, plain|Müsli, ohne Zucker|360|10|62|6|8|12|20|50|1 serving
Muesli, with fruit and sugar|Früchtemüsli|345|8|66|5|7|20|50|
Cornflakes|Cornflakes|378|7|84|0.9|3|8|600|30|1 serving
Granola|Knuspermüsli, Granola|450|9|62|18|6|22|50|
Rice, white, raw|Reis, weiß, roh|360|6.6|79|0.6|1.3|0.1|5
Rice, white, cooked|Reis, weiß, gekocht|130|2.7|28.2|0.3|0.4|0.1|1
Basmati rice, cooked|Basmatireis, gekocht|121|3.5|25|0.4|0.4|0|1
Brown rice, cooked|Vollkornreis, gekocht|123|2.7|25.6|1|1.6|0.2|4
Wild rice, cooked|Wildreis, gekocht|101|4|21|0.3|1.8|0.7|3
Pasta, dry|Nudeln, Teigwaren, trocken|356|12.5|71|1.5|3|3|6
Pasta, cooked|Nudeln, gekocht|158|5.8|30.9|0.9|1.8|0.6|1
Whole wheat pasta, cooked|Vollkornnudeln, gekocht|149|6|28|1|4|1|4
Egg noodles, cooked|Eiernudeln, gekocht|138|4.5|25|2|1|0.5|5
Spaetzle|Spätzle, gekocht|165|6|28|3|1.5|0.5|180
Gnocchi|Gnocchi|146|3.5|32|0.6|1.5|1|450
Couscous, cooked|Couscous, gekocht|112|3.8|23.2|0.2|1.4|0.1|5
Bulgur, cooked|Bulgur, gekocht|83|3.1|18.6|0.2|4.5|0.1|5
Quinoa, cooked|Quinoa, gekocht|120|4.4|21.3|1.9|2.8|0.9|7
Millet, cooked|Hirse, gekocht|119|3.5|23.7|1|1.3|0.1|2
Polenta, cooked|Polenta, gekocht|70|1.6|15|0.4|1|0.1|180
Buckwheat, cooked|Buchweizen, gekocht|92|3.4|19.9|0.6|2.7|0.9|4
Wheat bread, white|Weißbrot, Toastbrot|265|9|49|3.2|2.7|5|491|30|1 slice
Whole wheat bread|Vollkornbrot|247|13|41|3.4|7|4|450|45|1 slice
Rye bread|Roggenbrot|259|8.5|48|3.3|5.8|4|660|50|1 slice
Mixed rye bread|Mischbrot|250|8|48|1.5|4|3|550|50|1 slice
Pumpernickel|Pumpernickel|200|6|38|1|8|4|500|
Bread roll (Brötchen)|Brötchen, Semmel|270|9|54|1.5|3|3|550|50|1 roll
Whole grain roll|Vollkornbrötchen|250|10|45|2|7|2|500|60|1 roll
Pretzel (Laugenbrezel)|Laugenbrezel|280|9|56|2|3|2|1300|100|1 pretzel
Baguette|Baguette|274|9|56|1|2.5|3|600|
Toast, whole grain|Vollkorntoast|245|10|42|3.5|6|4|420|30|1 slice
Wrap tortilla (wheat)|Weizentortilla, Wrap|306|8|50|8|3|3|600|60|1 wrap
Naan bread|Naan|290|9|50|5|2|3|500|
Crispbread (Knäckebrot)|Knäckebrot|340|10|64|2|13|2|400|10|1 slice
Rice cakes|Reiswaffeln|387|8|82|3|2.5|0.5|30|9|1 cake
Pancakes|Pfannkuchen, Eierkuchen|190|6|27|6.5|1|5|300
Flour, wheat (type 405)|Weizenmehl Type 405|348|10.6|72|1|3.5|0.3|2
Flour, whole wheat|Weizenvollkornmehl|340|13|61|2.5|10|0.5|3
Breadcrumbs|Semmelbrösel|395|13|72|5|4|3|700
# Potatoes
Potato, boiled|Kartoffeln, gekocht|77|2|17|0.1|1.8|0.8|5
Potato, raw|Kartoffeln, roh|71|2|14.8|0.1|2|0.8|3
Baked potato|Ofenkartoffel|93|2.5|21|0.1|2.2|1.2|10
French fries|Pommes frites|312|3.4|41|15|3.8|0.3|210
French fries, oven|Pommes frites, Backofen|160|3|27|4.5|3|0.5|100
Mashed potatoes|Kartoffelpüree|88|2|14|3|1.5|1.5|300
Potato dumpling|Kartoffelkloß|110|2.5|23|0.5|1.5|0.5|300
Sweet potato, baked|Süßkartoffel, gebacken|90|2|20.7|0.2|3.3|6.5|36
Sweet potato, raw|Süßkartoffel, roh|86|1.6|20.1|0.1|3|4.2|55
Hash browns|Rösti, Kartoffeltaler|265|3|32|14|3|0.5|400
# Vegetables
Tomato|Tomate|18|0.9|3.9|0.2|1.2|2.6|5|120|1 medium
Cherry tomatoes|Kirschtomaten|18|0.9|3.9|0.2|1.2|2.6|5
Tomato, canned, chopped|Tomaten, stückig, Dose|21|1.2|4|0.2|1.2|3|130
Tomato paste|Tomatenmark|82|4.3|19|0.5|4|12|60|15|1 tbsp
Cucumber|Gurke|15|0.7|3.6|0.1|0.5|1.7|2
Bell pepper, red|Paprika, rot|31|1|6|0.3|2.1|4.2|4|150|1 pepper
Bell pepper, green|Paprika, grün|20|0.9|4.6|0.2|1.7|2.4|3
Carrot|Karotte, Möhre|41|0.9|9.6|0.2|2.8|4.7|69|70|1 medium
Onion|Zwiebel|40|1.1|9.3|0.1|1.7|4.2|4
Spring onion|Frühlingszwiebel|32|1.8|7.3|0.2|2.6|2.3|16
Garlic|Knoblauch|149|6.4|33|0.5|2.1|1|17|3|1 clove
Leek|Lauch, Porree|61|1.5|14|0.3|1.8|3.9|20
Broccoli, raw|Brokkoli, roh|34|2.8|6.6|0.4|2.6|1.7|33
Broccoli, cooked|Brokkoli, gegart|35|2.4|7.2|0.4|3.3|1.4|41
Cauliflower|Blumenkohl|25|1.9|5|0.3|2|1.9|30
Zucchini|Zucchini|17|1.2|3.1|0.3|1|2.5|8
Eggplant|Aubergine|25|1|6|0.2|3|3.5|2
Spinach, raw|Spinat, roh|23|2.9|3.6|0.4|2.2|0.4|79
Spinach, frozen/cooked|Spinat, gegart|23|3|3.8|0.3|2.4|0.4|70
Kale|Grünkohl|49|4.3|8.8|0.9|3.6|2.3|38
Lettuce, iceberg|Eisbergsalat|14|0.9|3|0.1|1.2|2|10
Lettuce, romaine|Römersalat|17|1.2|3.3|0.3|2.1|1.2|8
Arugula (Rocket)|Rucola|25|2.6|3.7|0.7|1.6|2|27
Mixed salad leaves|Blattsalat gemischt|17|1.5|3|0.2|1.5|1.5|15
White cabbage|Weißkohl|25|1.3|5.8|0.1|2.5|3.2|18
Red cabbage|Rotkohl|31|1.4|7.4|0.2|2.1|3.8|27
Sauerkraut|Sauerkraut|19|0.9|4.3|0.1|2.9|1.8|661
Kohlrabi|Kohlrabi|27|1.7|6.2|0.1|3.6|2.6|20
Brussels sprouts|Rosenkohl|43|3.4|9|0.3|3.8|2.2|25
Green beans|Grüne Bohnen|31|1.8|7|0.2|2.7|3.3|6
Corn, canned|Mais, Dose|81|2.5|15|1.2|2.5|3|250
Sweetcorn on the cob|Maiskolben, gekocht|96|3.4|21|1.5|2.4|4.5|15
Mushrooms (champignons)|Champignons|22|3.1|3.3|0.3|1|2|5
Asparagus, white|Spargel, weiß|20|2.2|3.9|0.1|1.5|1.9|2
Asparagus, green|Spargel, grün|20|2.2|3.9|0.1|2.1|1.9|2
Beetroot, cooked|Rote Bete, gekocht|44|1.7|10|0.2|2|8|78
Celery stalk|Staudensellerie|16|0.7|3|0.2|1.6|1.3|80
Celeriac|Knollensellerie|42|1.5|9|0.3|1.8|1.6|100
Radish|Radieschen|16|0.7|3.4|0.1|1.6|1.9|39
Pumpkin|Kürbis|26|1|6.5|0.1|0.5|2.8|1
Butternut squash, baked|Butternutkürbis, gebacken|45|1|12|0.1|2|2.2|4
Avocado|Avocado|160|2|8.5|14.7|6.7|0.7|7|100|0.5 avocado
Olives, green|Oliven, grün|145|1|3.8|15.3|3.3|0|1556|
Pickles (gherkins)|Gewürzgurken|16|0.5|2.3|0.2|1|1.5|800|
Frozen vegetables mix|TK-Gemüsemischung|45|2.5|7|0.5|3|3|40
Ratatouille|Ratatouille|45|1.2|6|2|2|4|200
# Fruit
Apple|Apfel|52|0.3|13.8|0.2|2.4|10.4|1|180|1 medium
Banana|Banane|89|1.1|22.8|0.3|2.6|12.2|1|118|1 medium
Orange|Orange|47|0.9|11.8|0.1|2.4|9.4|0|150|1 medium
Mandarin|Mandarine|53|0.8|13.3|0.3|1.8|10.6|2|75|1 piece
Lemon|Zitrone|29|1.1|9.3|0.3|2.8|2.5|2
Grapefruit|Grapefruit|42|0.8|10.7|0.1|1.6|6.9|0
Pear|Birne|57|0.4|15.2|0.1|3.1|9.8|1|180|1 medium
Peach|Pfirsich|39|0.9|9.5|0.3|1.5|8.4|0
Nectarine|Nektarine|44|1.1|10.6|0.3|1.7|7.9|0
Apricot|Aprikose|48|1.4|11.1|0.4|2|9.2|1|35|1 piece
Plum|Pflaume|46|0.7|11.4|0.3|1.4|9.9|0|65|1 piece
Cherries|Kirschen|63|1.1|16|0.2|2.1|12.8|0
Strawberries|Erdbeeren|32|0.7|7.7|0.3|2|4.9|1
Raspberries|Himbeeren|52|1.2|11.9|0.7|6.5|4.4|1
Blueberries|Heidelbeeren, Blaubeeren|57|0.7|14.5|0.3|2.4|10|1
Blackberries|Brombeeren|43|1.4|9.6|0.5|5.3|4.9|1
Grapes|Weintrauben|69|0.7|18.1|0.2|0.9|15.5|2
Watermelon|Wassermelone|30|0.6|7.6|0.2|0.4|6.2|1
Melon, cantaloupe|Honigmelone, Cantaloupe|34|0.8|8.2|0.2|0.9|7.9|16
Pineapple|Ananas|50|0.5|13.1|0.1|1.4|9.9|1
Mango|Mango|60|0.8|15|0.4|1.6|13.7|1|200|1 mango
Kiwi|Kiwi|61|1.1|14.7|0.5|3|9|3|75|1 kiwi
Papaya|Papaya|43|0.5|11|0.3|1.7|7.8|8
Pomegranate|Granatapfel|83|1.7|18.7|1.2|4|13.7|3
Fig, fresh|Feige, frisch|74|0.8|19.2|0.3|2.9|16.3|1
Dates, dried|Datteln, getrocknet|282|2.5|75|0.4|8|63|2|24|1 date
Raisins|Rosinen|299|3.1|79|0.5|3.7|59|11
Dried apricots|Trockenaprikosen|241|3.4|63|0.5|7.3|53|10
Dried cranberries|Cranberries, getrocknet|308|0.1|82|1.4|5.3|72|5
Coconut, grated|Kokosraspeln|660|6.9|24|65|16|7|20
Apple sauce, unsweetened|Apfelmus, ungesüßt|42|0.2|11|0.1|1.3|9|2
Orange juice|Orangensaft|45|0.7|10.4|0.2|0.2|8.4|1
Apple juice|Apfelsaft|46|0.1|11.3|0.1|0.2|9.9|2
# Nuts, seeds & oils
Almonds|Mandeln|579|21.2|21.6|49.9|12.5|4.4|1|28|1 handful
Walnuts|Walnüsse|654|15.2|13.7|65.2|6.7|2.6|2|28|1 handful
Cashews|Cashewkerne|553|18.2|30.2|43.9|3.3|5.9|12|28|1 handful
Peanuts, roasted|Erdnüsse, geröstet|599|26|16|52|8.5|4|6|28|1 handful
Hazelnuts|Haselnüsse|628|15|16.7|60.8|9.7|4.3|0|28|1 handful
Pistachios|Pistazien|562|20.2|27.2|45.3|10.6|7.7|1|28|1 handful
Brazil nuts|Paranüsse|659|14.3|11.7|67.1|7.5|2.3|3
Pecans|Pekannüsse|691|9.2|13.9|72|9.6|4|0
Macadamia nuts|Macadamianüsse|718|7.9|13.8|75.8|8.6|4.6|5
Mixed nuts|Nussmischung|607|20|21|54|7|5|5|30|1 handful
Chia seeds|Chiasamen|486|16.5|42.1|30.7|34.4|0|16|15|1 tbsp
Flax seeds|Leinsamen|534|18.3|28.9|42.2|27.3|1.6|30|10|1 tbsp
Sunflower seeds|Sonnenblumenkerne|584|20.8|20|51.5|8.6|2.6|9
Pumpkin seeds|Kürbiskerne|559|30.2|10.7|49|6|1.4|7
Sesame seeds|Sesam|573|17.7|23.4|49.7|11.8|0.3|11
Olive oil|Olivenöl|884|0|0|100|0|0|2|14|1 tbsp
Rapeseed oil|Rapsöl|884|0|0|100|0|0|0|14|1 tbsp
Sunflower oil|Sonnenblumenöl|884|0|0|100|0|0|0|14|1 tbsp
Coconut oil|Kokosöl|862|0|0|100|0|0|0|14|1 tbsp
Mayonnaise|Mayonnaise|680|1.1|0.6|75|0|0.6|635|15|1 tbsp
Mayonnaise, light|Mayonnaise light|290|1|10|28|0|5|700|
# Sweets & snacks
Dark chocolate 70%|Zartbitterschokolade 70 %|598|7.8|45.9|42.6|10.9|24|20|10|1 square
Milk chocolate|Vollmilchschokolade|535|7.7|59.4|29.7|3.4|56|79|10|1 square
Nut nougat cream (Nutella)|Nuss-Nougat-Creme|539|6.3|57.5|30.9|3.4|56.3|42|15|1 tbsp
Gummy bears|Gummibärchen|343|6.9|77|0.5|0|46|20
Licorice|Lakritz|350|4|80|1|2|50|100
Butter cookies|Butterkekse|470|7|71|17|2|21|350|
Tea biscuit|Keks, Butterkeks|440|8|74|12|2|20|300|
Potato chips|Kartoffelchips|536|6.6|53|34|4.4|0.5|525|30|1 handful
Tortilla chips|Tortilla Chips|489|7|60|25|5|1|500|
Salted pretzel sticks|Salzstangen|380|10|74|4|3|2|2500|
Popcorn, air popped|Popcorn, ungesüßt|387|13|78|4.5|15|0.9|8
Protein bar|Proteinriegel|370|33|35|11|6|6|200|60|1 bar
Muesli bar|Müsliriegel|390|6|65|12|5|28|100|25|1 bar
Ice cream, vanilla|Vanilleeis|207|3.5|24|11|0.7|21|80|
Croissant|Croissant|406|8.2|45.8|21|2.6|11.3|400|60|1 croissant
Donut|Donut, Berliner|370|5.5|45|18|1.5|18|300|70|1 donut
Cake, plain (marble)|Marmorkuchen|390|5.5|50|19|1|30|250|
Cheesecake|Käsekuchen|321|5.5|26|22|0.3|20|300|
Apple strudel|Apfelstrudel|230|3|35|9|2|14|100
Honey|Honig|304|0.3|82.4|0|0.2|82.1|4|21|1 tbsp
Jam|Marmelade, Konfitüre|250|0.4|62|0.1|1|58|20|20|1 tbsp
Maple syrup|Ahornsirup|260|0|67|0|0|60|12
Sugar, white|Zucker, weiß|400|0|100|0|0|100|1|4|1 tsp
Brown sugar|Brauner Zucker|380|0|98|0|0|97|28
# Drinks
Water|Wasser|0|0|0|0|0|0|2
Coffee, black|Kaffee, schwarz|2|0.3|0|0|0|0|5
Cappuccino|Cappuccino|35|2|3|1.8|0|3|30
Latte macchiato|Latte Macchiato|50|2.7|4.3|2.6|0|4.3|38
Tea, unsweetened|Tee, ungesüßt|1|0|0.2|0|0|0|3
Cola|Cola|42|0|10.6|0|0|10.6|4
Cola zero|Cola Zero|0.4|0|0|0|0|0|10
Lemonade|Limonade|40|0|10|0|0|10|10
Energy drink|Energy Drink|45|0|11|0|0|11|90
Apple spritzer|Apfelschorle|22|0|5.2|0|0|5|3
Beer|Bier, Pils|43|0.5|3.5|0|0|0|4
Wheat beer|Weizenbier|45|0.5|3.7|0|0|0|5
Wine, red|Rotwein|85|0.1|2.6|0|0|0.6|4
Wine, white|Weißwein|82|0.1|2.6|0|0|1|5
Vodka|Wodka|231|0|0|0|0|0|1
Smoothie, fruit|Smoothie, Früchte|55|0.6|12.5|0.3|1|11|5
# Sauces, spreads & condiments
Ketchup|Ketchup|112|1.2|26|0.1|0.3|22|900|15|1 tbsp
Mustard|Senf|66|4.4|6|3.3|3|2|1400|10|1 tsp
Soy sauce|Sojasoße|53|8|4.9|0.6|0.8|0.4|5500|15|1 tbsp
Pesto|Pesto|450|5|4|45|2|2|700|
Tomato sauce (passata)|Passierte Tomaten|30|1.4|5.5|0.2|1.5|4|200
Bolognese sauce|Bolognesesauce|80|5|6|4|1|4|400
Curry ketchup|Currysoße, Curryketchup|110|1|25|0.5|0.5|22|1000
Vinaigrette|Salatdressing, Vinaigrette|180|0.5|8|16|0|6|700
Balsamic vinegar|Balsamicoessig|88|0.5|17|0|0|15|23
Vegetable stock|Gemüsebrühe|5|0.2|0.8|0.1|0|0.4|1000
Salt|Speisesalz|0|0|0|0|0|0|38758
# Prepared & fast food
Pizza Margherita|Pizza Margherita|250|11|33|8|2|3|600|
Pizza, frozen salami|Tiefkühlpizza Salami|255|10|30|10|2|3|700|
Döner kebab|Döner Kebab|215|13|20|9|2|3|500|
Burger, cheeseburger|Cheeseburger|295|15|30|14|1.5|6|600|
Hamburger, beef|Hamburger, Rindfleisch|260|14|25|12|1.5|5|500|
Currywurst with sauce|Currywurst|220|10|10|16|1|8|900|
Lasagne|Lasagne|135|7|12|6|1|3|300
Spaghetti Bolognese|Spaghetti Bolognese|140|7|16|5|1.5|3|350
Spaghetti carbonara|Spaghetti Carbonara|190|8|20|9|1|1|400
Fried rice|Gebratener Reis|163|4.5|25|5|1|1|400
Sushi, maki|Sushi, Maki|140|4|27|1|1|3|400
Chicken curry with rice|Hühnercurry mit Reis|130|8|15|4|1|2|350
Chili con carne|Chili con Carne|110|8|10|4|3|3|400
Lentil soup|Linsensuppe|75|4.5|11|1.5|3|1.5|350
Tomato soup|Tomatensuppe|45|1|7|1.5|1|4|400
Chicken noodle soup|Hühnersuppe mit Nudeln|40|3|5|1|0.5|0.5|400
Goulash|Gulasch|130|12|4|7|1|2|400
Roulade, beef|Rinderroulade|160|18|3|8|0.5|1|300
Falafel|Falafel|333|13|32|18|5|4|585|17|1 ball
Spring roll|Frühlingsrolle|200|5|25|9|2|3|500|
Pizza dough|Pizzateig|270|8|52|3|2|2|500
`;

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function n(v: string | undefined): number {
  const x = parseFloat((v ?? "0").replace(",", "."));
  return Number.isFinite(x) ? x : 0;
}

export const GENERIC_FOODS: SeedFood[] = [];
const seenIds = new Set<string>();
for (const raw of TABLE.split("\n")) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) continue;
  const p = line.split("|");
  if (p.length < 9) continue;
  const [en, de, kcal, prot, carb, fat, fiber, sugar, sodium, srv, label] = p;
  let id = `gen-${slug(en)}`;
  while (seenIds.has(id)) id += "-2";
  seenIds.add(id);
  const servingSize = n(srv) > 0 ? n(srv) : 100;
  const f = servingSize / 100;
  const r1 = (x: number) => Math.round(x * f * 10) / 10;
  GENERIC_FOODS.push({
    externalId: id,
    name: `${en} (${de})`,
    brand: "Generic",
    servingSize,
    servingUnit: "g",
    caloriesKcal: Math.round(n(kcal) * f),
    proteinG: r1(n(prot)),
    carbsG: r1(n(carb)),
    fatG: r1(n(fat)),
    fiberG: r1(n(fiber)),
    sugarG: r1(n(sugar)),
    sodiumMg: Math.round(n(sodium) * f),
    servingLabel: label?.trim() || null,
  } as SeedFood);
}
