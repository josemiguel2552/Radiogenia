/**
 * El vocabulario radiológico de la versión instalada, por idioma: para saber
 * qué palabra de un dictado no es del oficio y qué términos suenan como ella.
 */
import { buildClinicalReferenceData } from "./chatbot-knowledge";
import * as listas from "./clinical-checklist-kb";
import { QUESTIONS } from "./game-questions";
import { plegar } from "./informe-local";
import { getAllDefaults } from "./normality-defaults";
import { getRadiologyKeyterms } from "./radiology-keywords";
import { translateTemplate } from "./section-translate";
import { DEFAULT_TEMPLATES } from "./templates";
import { getWhisperPrompt } from "./whisper-prompts";

export type IdiomaVoz = "es" | "en" | "pt";

/** Lo que no sale en las plantillas ni en las guías. Separado por espacios. */
const TERMINOS: Record<IdiomaVoz, string> = {
  es: `hígado hepático bazo esplénico páncreas pancreático vesícula biliar colédoco cístico vías riñón riñones renal uréter vejiga uretra próstata prostático seminales útero endometrio miometrio cérvix ovario ovarios anexos trompa vagina testículo epidídimo escroto pene estómago gástrico duodeno yeyuno íleon ciego cecal apéndice apendicular colon sigma sigmoide recto ano rectal esófago cardias píloro hiato hiatal peritoneo peritoneal mesenterio epiplón omento retroperitoneo suprarrenal suprarrenales adrenal
aorta aórtico cava porta portal esplénica mesentérica ilíaca ilíacas femoral poplítea tibial peronea carótida vertebral basilar subclavia axilar braquial radial cubital coronaria pulmonar vena venas arteria arterias vascular aneurisma disección trombo trombosis émbolo embolia repleción permeable estenosis oclusión placa ateroma ateromatosis
pulmón pulmones pulmonar lóbulo lobar segmento língula bronquio bronquios bronquial bronquiolo tráquea traqueal carina hilio hilios hiliar hiliares pleura pleural derrame neumotórax mediastino mediastínico pericardio pericárdico corazón cardíaco aurícula ventrículo ventrículos ventricular septo tabique válvula diafragma intersticial septal reticular panal enfisema centrolobulillar paraseptal bulla bullas atelectasia laminar consolidación broncograma vidrio deslustrado nódulo nódulos micronódulos masa cavitada cavidades espiculado espiculados lobulado
cerebro cerebral cerebelo cerebeloso tronco encéfalo bulbo protuberancia mesencéfalo tálamo ganglios basales cápsula cuerpo calloso hipocampo ínsula frontal parietal temporal occipital surcos cisternas basales subaracnoidea subaracnoideo subdural epidural parenquimatoso isquemia isquémico infarto gliosis leucoaraiosis sustancia blanca gris corteza cortical meninges meníngeo hipófisis hipofisario silla turca órbita orbitario senos paranasales maxilar maxilares frontales etmoidal etmoidales esfenoidal mastoides oído fosa posterior craneal cráneo
tiroides tiroideo paratiroides parótida submandibular laringe faringe amígdala lengua cervical cervicales supraclavicular
columna vértebra vértebras vertebral vertebrales disco discal discos protrusión extrusión hernia foramen foraminal receso conducto canal medular médula cono cauda raíz raíces radicular facetario facetarios ligamento ligamentos amarillo pedículo lámina apófisis espinosa paravertebral paravertebrales listesis espondilosis escoliosis lordosis cifosis platillo platillos sacro sacroilíaca coxis
hueso óseo ósea óseos medular fractura fracturas fémur femoral tibia peroné rótula rotuliana rotuliano patelar cadera acetábulo pubis pubiana isquion ilíaco pala húmero humeral radio cúbito carpo escafoides semilunar metacarpiano falange clavícula escápula esternón costilla costillas costal costales calcáneo astrágalo tarso metatarsiano cóndilo cóndilos epicóndilo tuberosidad trocánter diáfisis metáfisis epífisis
articular articulación menisco meniscos meniscal cruzado cruzados anterior colateral tendón tendones supraespinoso infraespinoso subescapular redondo bíceps tríceps cuádriceps aquiles manguito rotador rotadores bursa bursitis subacromial acromion acromioclavicular glenohumeral labrum rodete cartílago condropatía condromalacia sinovial sinovitis artrosis artritis osteofito osteofitos geoda geodas
lesión lesiones quiste quistes quístico simple complejo cortical corticales hemangioma angioma adenoma carcinoma metástasis metastásico lipoma mioma miomas pólipo absceso colección hematoma hemorragia edema lítica lítico blástica esclerosa calcificación calcificaciones microcalcificaciones necrosis realce captación hipodenso hipodensa hiperdenso isodenso hipointenso hiperintenso hiperintensa isointenso hipoecoico hipoecogénico hiperecogénico anecoico ecogenicidad difusión restricción señal atenuación densidad contraste gadolinio
adenopatía adenopatías ganglio ganglios ganglionar axilares axilar inguinal inguinales retroperitoneales ascitis líquido libre litiasis cálculo cálculos colelitiasis colecistitis hidronefrosis pielocalicial ectasia divertículo divertículos diverticulosis diverticulitis apendicitis obstrucción íleo vólvulo perforación neumoperitoneo esteatosis cirrosis esplenomegalia hepatomegalia trabeculación grasa mural parietal engrosamiento pared paredes calibre difusa difuso focal focales múltiples solitario sólido sólida mama mamario cuadrante pezón areola retracción asimetría distorsión agrupadas folículo folículos anteversión retroversión douglas wirsung`,
  en: `liver hepatic spleen splenic pancreas pancreatic gallbladder biliary bile duct ducts kidney kidneys renal ureter bladder urethra prostate seminal uterus uterine endometrium endometrial myometrium cervix ovary ovaries adnexa adnexal testis scrotum stomach gastric duodenum jejunum ileum cecum appendix colon colonic sigmoid rectum rectal esophagus hiatal hiatus peritoneum peritoneal mesentery mesenteric omentum adrenal adrenals bowel
aorta aortic cava portal iliac femoral popliteal carotid vertebral coronary pulmonary artery arteries vein veins venous aneurysm dissection thrombus thrombosis embolism filling patent stenosis occlusion plaque atherosclerotic
lung lungs lobe lobes lobar lingula bronchus bronchial trachea tracheal carina hilum hilar pleura pleural effusion pneumothorax mediastinum mediastinal pericardium pericardial heart cardiac atrium ventricle ventricles ventricular septum diaphragm interstitial septal reticular honeycombing emphysema centrilobular atelectasis consolidation bronchogram ground-glass nodule nodules mass spiculated lobulated cavitation
brain cerebral cerebellum cerebellar brainstem thalamus basal ganglia corpus callosum hippocampus frontal parietal temporal occipital sulci cisterns subarachnoid subdural epidural intraparenchymal ischemia infarct gliosis white gray matter cortex cortical meningeal pituitary sella orbit orbital sinuses paranasal maxillary ethmoid sphenoid mastoid thyroid parathyroid parotid submandibular larynx pharynx cervical supraclavicular
spine vertebra vertebrae vertebral disc discs disk bulge protrusion extrusion herniation foramen foraminal recess canal cord conus cauda nerve root roots facet ligament ligaments flavum pedicle lamina spinous paraspinal spondylolisthesis spondylosis scoliosis lordosis endplate sacrum sacroiliac
bone osseous marrow fracture femur tibia fibula patella patellar hip acetabulum pubic humerus humeral radius ulna scaphoid clavicle scapula sternum rib ribs calcaneus condyle trochanter joint articular meniscus meniscal cruciate collateral tendon tendons supraspinatus infraspinatus subscapularis biceps rotator cuff bursa bursitis acromioclavicular labrum cartilage synovial osteoarthritis osteophyte osteophytes degenerative
lesion lesions cyst cysts cystic simple hemangioma adenoma carcinoma metastasis metastases lipoma fibroid polyp abscess collection hematoma hemorrhage edema lytic sclerotic calcification calcifications microcalcifications necrosis enhancement hypodense hyperdense hypointense hyperintense hypoechoic hyperechoic anechoic echogenicity diffusion restriction signal attenuation density contrast lymph node nodes adenopathy lymphadenopathy axillary inguinal retroperitoneal ascites fluid stone stones calculus cholelithiasis cholecystitis hydronephrosis diverticulum diverticula diverticulosis diverticulitis appendicitis obstruction pneumoperitoneum steatosis cirrhosis splenomegaly hepatomegaly stranding wall thickening caliber diffuse focal breast quadrant nipple retraction asymmetry distortion`,
  pt: `fígado hepático baço esplênico pâncreas pancreático vesícula biliar colédoco rim rins renal ureter bexiga uretra próstata útero endométrio miométrio ovário ovários anexos testículo estômago gástrico duodeno jejuno íleo ceco apêndice cólon sigmoide reto esôfago hiato hiatal peritônio mesentério retroperitônio suprarrenal suprarrenais adrenal
aorta aórtico cava porta ilíaca femoral carótida vertebral coronária pulmonar veia veias artéria artérias aneurisma dissecção trombo trombose embolia enchimento pérvia estenose oclusão placa ateroma
pulmão pulmões pulmonar lobo lobos lobar segmento língula brônquio brônquios brônquica traqueia carina hilo hilos hilar hilares pleura pleural derrame pneumotórax mediastino mediastinal pericárdio pericárdico coração cardíaco átrio ventrículo ventrículos septo diafragma intersticial septal reticular enfisema centrolobular atelectasia consolidação broncograma vidro fosco nódulo nódulos massa espiculado lobulado
cérebro cerebral cerebelo tronco tálamo núcleos base corpo caloso hipocampo frontal parietal temporal occipital sulcos cisternas subaracnóidea subdural epidural isquemia infarto gliose substância branca cinzenta córtex cortical hipófise sela túrcica órbita seios paranasais maxilar maxilares etmoidal esfenoidal mastoide tireoide parótida submandibular laringe faringe cervical cervicais
coluna vértebra vértebras vertebral vertebrais disco discal discos protrusão extrusão hérnia forame foraminal recesso canal medula medular espinal espinhal cone raiz raízes facetária facetárias ligamento ligamentos amarelo listese espondilose escoliose platô sacro sacroilíaca
osso óssea ósseo fratura fêmur tíbia fíbula patela patelar quadril acetábulo púbis úmero rádio ulna escafoide clavícula escápula esterno costela costelas côndilo articular articulação menisco meniscos cruzado colateral tendão supraespinhal infraespinhal subescapular bíceps manguito rotador bursa bursite acromioclavicular lábio cartilagem sinovial artrose osteófito osteófitos degenerativas
lesão lesões cisto cistos cístico simples cortical corticais hemangioma adenoma carcinoma metástase metástases lipoma mioma miomas pólipo abscesso coleção hematoma hemorragia edema lítica calcificação calcificações microcalcificações necrose realce hipodenso hiperdenso hipointenso hiperintenso hipoecoico hiperecoico anecoico difusão restrição sinal atenuação densidade contraste linfonodo linfonodos linfonodomegalia axilar axilares inguinal retroperitoneais ascite líquido livre litíase cálculo cálculos colelitíase colecistite hidronefrose divertículo divertículos diverticulose diverticulite apendicite obstrução pneumoperitônio esteatose cirrose esplenomegalia hepatomegalia gordura espessamento parede paredes finas calibre difusa focal mama quadrante`,
};

/** Palabras corrientes de un informe: no son del oficio, pero nunca están fuera de lugar. */
const CORRIENTES = new Set(plegar(`para como desde hasta entre sobre bajo ante tras segun durante mediante aunque tambien ademas donde cuando mismo misma cada otro otra otros otras todo toda todos todas algun alguna algunos algunas esta este estos estas esto dicho dicha cual cuales tiene tienen presenta presentan muestra muestran existe existen observa observan aprecia aprecian identifica identifican visualiza visualizan describe mide miden midiendo hacia leve leves ligero ligera ligeramente moderado moderada moderados severo severa grave pequeno pequena pequenos pequenas grande grandes mayor menor maximo maxima minimo minima aproximadamente aproximado alrededor menos previo previa previos actual estudio paciente respecto comparacion estable estables cambios probable posible compatible sugestivo sugerente relacion resto demas ambos ambas unico unica varios varias numero cuantia grado tipo aspecto forma zona region nivel lado parte tercio extremo interior exterior interna interno externa externo lateral medial proximal distal central periferico alto bajo normal normales anormal sano buena libre punto coma parrafo milimetros centimetros metros unidades tamano cantidad poco distendida distendido cuerpo cabeza cuello cuerno arteria arterias liquido rotura rotura senal litiasis calibre lobulo lobulos ganglios bases base vena ventriculos opacidades pelvis derecho biliar
with from that this these those there their than then into over under about which while where when also same other another both each some any has have are was were been being shows seen noted present absent identified measures measuring mild moderate severe small large tiny minimal maximum enhance enhances nodes nodules approximately prior previous current study patient compared stable unchanged change changes likely possible compatible consistent suggestive related remainder otherwise within limits normal normally located abnormal upper lower middle inner outer side part third level aspect region area size shape period comma paragraph line
para como desde entre sobre apos durante onde quando mesmo mesma cada outro outra todos todas algum alguma este esta estes estas tem apresenta mostra observa observam identifica mede medindo leve leves discreto discreta moderado moderada acentuado pequeno pequena pequenos grande grandes maior menor aproximadamente previo atual exame paciente relacao estavel alteracoes sinais provavel possivel compativel sugestivo demais ambos ambas unico varios grau tipo aspecto forma regiao nivel lado terco normal normais tamanho calibre sinal espessura dimensoes linha virgula ponto`).split(/\s+/));

const raiz = (w: string) => plegar(w).replace(/(es|s)$/, "").replace(/[oae]$/, "");
const palabras = (t: string) => t.toLowerCase().match(/\p{L}{4,}/gu) || [];

const cache = new Map<IdiomaVoz, { formas: string[]; raices: Set<string> }>();
let todas: Set<string> | null = null;

function fuentes(l: IdiomaVoz): string {
  const plantillas = DEFAULT_TEMPLATES.map((t) => translateTemplate(Object.values(t).filter((x) => typeof x === "string").join("\n"), l)).join(" ");
  const juego = JSON.stringify(QUESTIONS, (k, v) => (["es", "en", "pt"].includes(k) && k !== l ? undefined : v));
  return [TERMINOS[l], getWhisperPrompt(l), getRadiologyKeyterms(l).join(" "), buildClinicalReferenceData(l), plantillas,
    l === "pt" ? "" : JSON.stringify(getAllDefaults(l).map((d) => Object.values(d))), l === "en" ? JSON.stringify(Object.values(listas)) : "", juego].join(" ");
}

function vocabulario(l: IdiomaVoz) {
  let v = cache.get(l);
  if (!v) {
    const raices = new Set(palabras(fuentes(l)).map(raiz));
    // Solo los términos propios se ofrecen como sustitutos: en las guías y el
    // juego hay también palabras corrientes.
    const formas = [...new Set(palabras([TERMINOS[l], getWhisperPrompt(l), getRadiologyKeyterms(l).join(" ")].join(" ")))].filter((w) => !CORRIENTES.has(plegar(w)));
    cache.set(l, v = { formas, raices });
  }
  return v;
}

export const terminos = (l: IdiomaVoz): string[] => vocabulario(l).formas;
export const esCorriente = (w: string): boolean => CORRIENTES.has(plegar(w));

/** ¿Sale en las plantillas, las guías o las listas de la app, en cualquier idioma? */
export function esMedica(w: string): boolean {
  todas ??= new Set((["es", "en", "pt"] as const).flatMap((l) => [...vocabulario(l).raices]));
  return todas.has(raiz(w));
}
