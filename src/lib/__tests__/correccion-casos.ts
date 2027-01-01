/** Dictados inventados. {mal|bien}: lo que escribió el dictado y lo que se dijo; «bien» vacío: no hay forma de saberlo. */
export type Caso = [lang: string, modalidad: string, texto: string];
export const CONTEXTO: Caso[] = [
  ["es", "TC", "Hígado de tamaño normal con un quiste {cordial|} de 12 mm. {Vaso|Bazo} de tamaño normal. Vía {pillar|biliar} no dilatada. Engrosamiento {mutual|mural} del sigma."],
  ["es", "TC", "{Enfermera|Enfisema} centrolobulillar en lóbulos superiores. Ganglios {hilarantes|hiliares} de 9 mm. No hay derrame {plural|pleural}. Hernia de {hielo|hiato} pequeña."],
  ["es", "RM", "Rotura del cuerno posterior del {mendigo|menisco} interno. Derrame {particular|articular} leve. Condropatía {rutinaria|rotuliana} grado II. Ligamento cruzado {interior|anterior} íntegro."],
  ["es", "RM", "Protrusión discal L4-L5 con estenosis {floral|foraminal} izquierda. Cono {modular|medular} de señal normal. Hemangioma en el cuerpo {cerebral|vertebral} de L2. Atrofia {cortical|cortical} leve."],
  ["es", "Ecografía", "Litiasis en la {película|vesícula} biliar de 8 mm. Riñón derecho con quiste {cortina|cortical} simple. {Vejez|Vejiga} poco distendida. Aorta de {calidad|calibre} normal."],
  ["es", "TC", "Fractura del {platino|platillo} tibial externo. Lesión {hipócrita|hipodensa} en el segmento VI. Trombo en la vena {puerta|porta}. {Próspera|Próstata} aumentada de tamaño."],
  ["en", "CT", "Small {plural|pleural} effusion on the right. Simple {renowned|renal} cyst measuring 14 mm. Mild {generic|degenerative} changes of the spine. Enlarged {hyena|hilar} lymph nodes."],
  ["pt", "TC", "{Braço|Baço} de dimensões normais. Sem derrame {plural|pleural}. Cálculo na {película|vesícula} biliar de 9 mm. {Rindo|Rins} sem hidronefrose."],
];
// Escritos antes de medir y sin usarlos para ajustar nada.
export const CONTEXTO2: Caso[] = [
  ["es", "TC", "Opacidades en {vidrio delicado|vidrio deslustrado} en ambas bases. {Cardenal|Cardias} sin engrosamientos. Glándulas {supersticiosas|suprarrenales} normales. Lesión {lírica|lítica} en la pala ilíaca derecha."],
  ["es", "RM", "Tendón del {súper amistoso|supraespinoso} con rotura parcial. {Bolsa|Bursa} subacromial distendida. Edema {ocio|óseo} en la cabeza humeral. Artrosis {acrobática|acromioclavicular} leve."],
  ["es", "RM", "Lesión {hiperactiva|hiperintensa} en T2 en el lóbulo {frontera|frontal} izquierdo. Ventrículos {literales|laterales} simétricos. {Hipotenusa|Hipófisis} de tamaño normal. Sin restricción en la {difusión|difusión}."],
  ["es", "TC", "{Divertida|Divertículos} en el colon izquierdo. Apéndice {cereal|cecal} de calibre normal. Líquido {libro|libre} en la pelvis. Adenopatías {retrospectivas|retroperitoneales} de 14 mm."],
  ["es", "Mamografía", "Microcalcificaciones {agrupadas|agrupadas} en el cuadrante superior externo de la {mama|mama} izquierda. Nódulo de márgenes {espectaculares|espiculados} de 11 mm. {Ganado|Ganglio} axilar de aspecto normal."],
  ["en", "MRI", "Tear of the medial {mini scuffs|meniscus}. Small joint {infusion|effusion}. The {patella|patella} is normally located. Bone marrow {enema|edema} in the lateral condyle."],
  ["pt", "RM", "Hérnia {digital|discal} em L5-S1. Canal {vegetal|vertebral} de calibre normal. Medula {especial|espinal} sem alterações de sinal."],
];
// Todo correcto, con términos que parecen palabras de otro sitio. No hay que tocar ni señalar nada.
export const LIMPIOS: Caso[] = [
  ["es", "RM", "Silla turca parcialmente vacía. Quiste de la bolsa de Rathke de 6 mm. Cola de caballo sin alteraciones. Hueso grande y ganchoso del carpo sin edema. Bursitis de la pata de ganso."],
  ["es", "TC", "Signo del remolino en los vasos mesentéricos con asas dilatadas. Patrón en empedrado en lóbulos inferiores. Árbol en brote en la língula. Vidrio deslustrado parcheado. Cayado aórtico de 32 mm."],
  ["es", "TC", "Trabeculación de la grasa perirrenal izquierda. Barro biliar en la vesícula. Hígado con realce en mosaico. Imagen en diana en el íleon terminal. Ventana ósea sin lesiones."],
  ["es", "Ecografía", "Tiroides en mapa geográfico con hilio graso conservado en los ganglios. Halo hipoecoico periférico. Cola de cometa en un nódulo coloide. Flujo en sube y baja en el cuello del pseudoaneurisma."],
  ["en", "CT", "Tree-in-bud nodules in the lingula. Crazy paving pattern in both lower lobes. Shock bowel is not present. The gallbladder contains sludge. Bamboo spine appearance. Pancake kidney."],
  ["pt", "TC", "Sela túrcica de aspecto normal. Padrão em vidro fosco nos lobos inferiores. Lama biliar na vesícula. Sinal do redemoinho nos vasos mesentéricos. Baço acessório de 9 mm."],
];
// Escritos antes de hacer el vocabulario y el método de elegir; solo para medir.
export const CONTEXTO3: Caso[] = [
  ["es", "TC", "Hígado con {estenosis|esteatosis} difusa leve. Páncreas sin dilatación del conducto de {virus|Wirsung}. {Riendas|Riñones} sin hidronefrosis. {Asistir|Ascitis} en cuantía moderada."],
  ["es", "TC", "Tromboembolismo en la arteria lobar inferior {cerrada|derecha}. {Cavidad|Cavidades} derechas sin dilatación. {Consolación|Consolidación} en la base izquierda con {bronco drama|broncograma} aéreo."],
  ["es", "RM", "Hernia {fiscal|discal} extruida L5-S1. {Ligadura|Ligamento} amarillo engrosado. {Receta|Receso} lateral estenosado. Músculos {paralelos|paravertebrales} con infiltración grasa."],
  ["es", "Ecografía", "{Estéreo|Útero} en anteversión. {Enduro metro|Endometrio} de 7 mm. {Ovación|Ovario} derecho con folículos. Fondo de saco de {Douglas|Douglas} libre."],
  ["es", "TC", "Hemorragia {subasta|subaracnoidea} en cisternas basales. {Ventiladores|Ventrículos} de tamaño normal. {Fuera|Fosa} posterior sin lesiones. Senos {maxilofaciales|maxilares} ocupados."],
  ["es", "TC", "{Tiradores|Tiroides} de tamaño normal. {Traje|Tráquea} permeable. Ganglios {axiales|axilares} de 8 mm. Nódulo {sonido|sólido} de 7 mm en la língula."],
  ["en", "CT", "The {spline|spleen} is normal. {Kitchens|Kidneys} enhance symmetrically. No {asides|ascites}. Small {higher|hiatal} hernia. The {panic Chris|pancreas} is unremarkable."],
  ["pt", "TC", "{Pâncreas|Pâncreas} sem dilatação ductal. {Bexiga|Bexiga} com paredes {finais|finas}. {Aurora|Aorta} de calibre normal. Hérnia de {ato|hiato} pequena."],
];
export const LIMPIOS2: Caso[] = [
  ["es", "TC", "Hígado de bordes lisos. Vesícula distendida, de paredes finas, con una litiasis en el infundíbulo. Páncreas lobulado con atrofia grasa. Arteria esplénica tortuosa. Pequeña cantidad de líquido en el receso hepatorrenal. Catéter venoso con la punta en la aurícula derecha."],
  ["es", "RM", "Menisco externo discoide sin rotura. Plica medial engrosada. Tendón rotuliano de morfología normal. Quiste de Baker con cuerpos libres en su interior. Ligamento lateral interno con esguince de bajo grado."],
  ["es", "TC", "Paciente intervenido, con clips quirúrgicos en el lecho vesicular. Anastomosis ileocólica permeable. Prótesis total de cadera izquierda con artefacto metálico. Marcapasos con electrodos en cavidades derechas. Espondilolistesis grado I."],
  ["en", "CT", "Status post cholecystectomy with clips in the gallbladder fossa. Scattered colonic diverticula without adjacent stranding. Right hip arthroplasty causes streak artifact. Bilateral pars defects at L5. The appendix is not visualized."],
  ["pt", "RM", "Menisco lateral sem sinais de rotura. Cisto de Baker com septos finos. Tendão patelar de espessura normal. Edema ósseo no planalto tibial medial. Pequeno derrame articular."],
];
// Tercera tanda, escrita antes de ampliar el vocabulario y de fijar los umbrales.
export const LIMPIOS3: Caso[] = [
  ["es", "TC", "Estudio realizado sin contraste intravenoso. Patrón en mosaico por atrapamiento aéreo. Bronquiectasias varicosas en la base derecha con impactación mucosa. Engrosamiento liso de los septos interlobulillares. Pequeño neumatocele residual."],
  ["es", "RM", "Lesión en gota de sebo adyacente al cuerpo calloso. Cavum del septum pellucidum como variante. Megacisterna magna. Espacios de Virchow-Robin prominentes. Asimetría de los senos transversos."],
  ["es", "Ecografía", "Vesícula alitiásica con pliegue en gorro frigio. Signo de Murphy negativo. Hernia umbilical de contenido graso, reductible. Próstata con lóbulo medio que protruye en el suelo vesical. Residuo postmiccional escaso."],
  ["es", "TC", "Fractura en caña de bambú no desplazada. Cuña anterior de la vértebra con pérdida de altura del treinta por ciento. Callo óseo en formación. Tornillos transpediculares bien posicionados. Partes blandas sin colecciones."],
  ["en", "CT", "Mosaic attenuation from air trapping. Misty mesentery with a small fat halo sign. Horseshoe kidney without stones. Retained surgical staples. Vertebral hardware is intact without loosening."],
  ["pt", "TC", "Aprisionamento aéreo em mosaico. Rim em ferradura sem cálculos. Parafusos transpediculares bem posicionados. Partes moles sem coleções. Vesícula com barro biliar e prega em barrete frígio."],
];
export const CONTEXTO4: Caso[] = [
  ["es", "TC", "{Espejo|Esplenomegalia} de 15 cm. {Círculos|Cálculos} renales bilaterales menores de 4 mm. Diverticulosis del {signo|sigma}. {Anemia|Aneurisma} de aorta abdominal de 42 mm."],
  ["es", "RM", "Meniscopatía {degenerada|degenerativa} del menisco externo. {Ruptor|Rotura} del ligamento {colosal|colateral} medial. Edema de la médula {ociosa|ósea}. Quiste {popular|poplíteo} de 30 mm."],
  ["es", "TC", "Engrosamiento {septiembre|septal} liso en lóbulos superiores. {Nódulos|Nódulos} en {árbol embrollado|árbol en brote}. Derrame {bicicleta|} bilateral. Cardiomegalia con {congresión|congestión} vascular."],
  ["es", "TC", "{Ganancias|Ganglios} mesentéricos de 6 mm. Páncreas {atlético|atrófico}. Quistes {hepatitis|hepáticos} simples. {Vesícula|Vesícula} sin {latitas|litiasis}."],
  ["en", "CT", "Mild {cardinal|cardiomegaly}. Small {party|pericardial} effusion. {Collapsed|Collapsed} right lower {love|lobe}. Old healed {rip|rib} fractures."],
  ["pt", "RM", "Rotura do {médico|menisco} medial. {Derrota|Derrame} articular moderado. Edema {oceano|ósseo} no côndilo femoral. {Cartilha|Cartilagem} patelar preservada."],
];
// Cuarta tanda, escrita antes del último ajuste de umbrales.
export const LIMPIOS4: Caso[] = [
  ["es", "TC", "Cambios posquirúrgicos en la pared abdominal con seroma organizado. Engrosamiento concéntrico del antro gástrico. Trabeculación difusa del mesenterio en relación con paniculitis. Ureterocele izquierdo. Vena renal izquierda retroaórtica."],
  ["es", "RM", "Fibras del tendón cuadricipital conservadas. Surco troclear poco profundo con displasia leve. Contusión ósea en espejo. Cuerpo de Hoffa con edema. Retináculo medial engrosado."],
  ["es", "TC", "Engrosamiento peribronquial con tapones mucosos. Opacidades parcheadas de distribución periférica. Cisura mayor desplazada. Tráquea en vaina de sable. Elevación del hemidiafragma derecho. Estudio degradado por movimiento respiratorio."],
  ["es", "Ecografía", "Testículos de ecoestructura homogénea. Microlitiasis testicular. Varicocele izquierdo con reflujo durante la maniobra de Valsalva. Hidrocele laminar. Conducto inguinal sin hernias."],
  ["en", "MRI", "Mucoid degeneration of the anterior cruciate ligament. Kissing contusions of the lateral compartment. Shallow trochlear groove. Mild chondral fissuring. Tethered cord is not seen."],
  ["pt", "TC", "Alterações pós-cirúrgicas na parede abdominal. Espessamento concêntrico do antro gástrico. Veia renal esquerda retroaórtica. Tampões mucosos nos brônquios segmentares. Exame degradado por movimento."],
];
export const CONTEXTO5: Caso[] = [
  ["es", "TC", "Masa {pancarta|pancreática} en la cabeza. Dilatación del {colegio|colédoco} de 14 mm. {Trompeta|Trombosis} de la vena porta. Nódulos {perezosos|peritoneales}."],
  ["es", "RM", "Lesión {explosiva|expansiva} en el {temblor|temporal} derecho. Edema {vaso genético|vasogénico}. Desviación de la línea {medida|media} de 6 mm. Quiste {arácnido|aracnoideo}."],
  ["es", "TC", "Nódulo {pulmonía|pulmonar} de 9 mm. Derrame {perjudicial|pericárdico} leve. {Estornudo|Esternón} sin fracturas. Enfisema {paradójico|paraseptal}."],
  ["en", "CT", "Small {plumber|pleural} effusion. {Atlantis|Atelectasis} at the left base. Enlarged {medicinal|mediastinal} nodes. No {pneumonia thorax|pneumothorax}."],
];
// Quinta tanda de informes correctos, escrita antes de la regla de terminaciones.
export const LIMPIOS5: Caso[] = [
  ["es", "TC", "Hernia inguinoescrotal con asa de sigma en su interior, sin signos de estrangulación. Pequeño lipoma en el cordón espermático. Ectasia del conducto pancreático principal. Nódulo adrenal con lavado típico de adenoma."],
  ["es", "RM", "Tenosinovitis del flexor largo del pulgar. Edema de la esponjosa en el hueso grande. Ganglión dorsal de 9 mm. Fibrocartílago triangular íntegro. Variante cubital negativa."],
  ["es", "TC", "Bronquiolitis con nódulos mal definidos de baja densidad. Secreciones en el bronquio intermediario. Engrosamiento pericárdico calcificado. Dispositivo implantado en la pared torácica izquierda. Fracturas costales antiguas consolidadas."],
  ["es", "RM", "Restos hemorrágicos en fase crónica. Malformación cavernosa temporal con anillo de hemosiderina. Atrofia de predominio frontal. Hipersialorrea no valorable. Dilatación ventricular acorde con la edad."],
  ["en", "CT", "Uncomplicated inguinal hernia containing fat. Chronic pancreatitis with ductal beading. Old granulomatous disease. Gynecomastia. Bronchiolitis with centrilobular nodules."],
  ["pt", "RM", "Tenossinovite dos flexores. Cisto gangliônico dorsal. Fibrocartilagem triangular íntegra. Derrame articular laminar. Sem fraturas ocultas."],
];
