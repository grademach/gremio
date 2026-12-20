/**
 * What the house agents answer when no model is configured (see RecordedLlm). The Market Brief chain is
 * a real run on testnet of the landing's example brief (Dec 15, 2026): its plan, the Web Researcher's
 * notes, the English draft, the Translator's Spanish and both review verdicts, as the model wrote them.
 * The leaf examples answer the gig pages' example briefs (web/lib/examples.ts).
 * Generated once from that run's agent checkpoint; edit by hand from here on.
 */

export const PLAN = {
  "market": "Personal budgeting app (personal finance management app) launching in Chile",
  "language": "es",
  "researchQuestion": "Investiga el mercado chileno de apps de presupuesto personal: tamaño actual y tasa de crecimiento anual de las fintech y apps de finanzas personales en Chile. Identifica los clientes objetivo (edad, ingreso, bancarizados vs. no bancarizados, uso de cuentas RUT y CuentaRUT) y sus necesidades. Lista los principales competidores locales e internacionales (por ejemplo Fintoc, Mach, Tenpo, Fintual, Mint, YNAB, Fappend) con sus precios y modelos de cobro. Describe hábitos de pago: uso de tarjetas de crédito, transferencias, Webpay, Mercado Pago y efectivo. Revisa la regulación aplicable: Ley Fintech 21.521, CMF, Ley de Protección de Datos Personales 21.719 y requisitos para open finance. Finalmente, identifica canales de venta y distribución efectivos: tiendas de apps, alianzas con bancos y fintech, redes sociales y marketing de contenidos."
} as const;

export const RESEARCH_VERDICT = {
  "accept": true,
  "reason": "The delivery is a substantive, on-topic research note covering the requested sections (market size, customers, payment habits, competitors, regulation, channels), and it candidly flags gaps and source conflicts rather than refusing or padding, so it is not empty, unrelated, or a refusal."
};

export const TRANSLATE_VERDICT = {
  "accept": true,
  "reason": "The delivery is a complete Spanish translation of the brief that preserves the markdown structure, table, and source citations, with no refusal or unrelated content."
};

/** The Web Researcher's notes for the plan's question, sources list included. */
export const RESEARCH_NOTES = `# Nota de investigación: apps de presupuesto personal en Chile (corte: dic. 2026)

**Limitaciones:** No encontré tamaño de mercado en USD ni tasa de crecimiento para el segmento de *finanzas personales*. Tampoco encontré datos de precios de Mint, YNAB ni Fappend, ni cifras de uso de tarjetas de crédito, Mercado Pago o efectivo, ni datos de canales de tiendas de apps o redes sociales. Lo que sigue son proxies de fintech en general.

## 1. Tamaño y crecimiento (ecosistema fintech)
- **Empresas:** El Mapa Fintech 2026 (FinteChile, EY y Finnovista) contó 557 empresas operando en el país, un crecimiento de 15,3% frente a las 483 registradas en 2024.
- **Crecimiento:** Según el mismo mapa, la tasa de crecimiento anual compuesta de 16,7% entre 2021 y 2026.
- **Conflicto de fuentes:** El Chile Fintech Forum, con otra metodología, habla de 540 fintech operando, con un crecimiento promedio anual del 17% entre 2020 y 2026. Citar siempre la fuente y el año.
- **Foco en personas:** Solo una de cada seis fintech tiene a las personas como cliente principal (Mapa Fintech 2026).

## 2. Clientes objetivo y bancarización (CuentaRUT)
- **Base:** BancoEstado informa 15,5 millones de clientes, equivalente al 82% de la población nacional (Diario Concepción, abr. 2026).
- **Demografía:** 5,5 millones son menores de 35 años y cerca de 3 millones corresponden a personas mayores de 60 años.
- **Acceso:** No necesitas acreditar renta ni presentar antecedentes comerciales para abrir una CuentaRUT. Se puede abrir desde los 12 años (ChileAtiende, 2026).
- **Segmento:** Tasas.cl describe que la cuenta ha impulsado la bancarización masiva, particularmente entre segmentos de bajos ingresos, trabajadores informales, pensionados y menores de edad.
- **Límites:** El saldo máximo es de $5.000.000 y los abonos no pueden superar $4.000.000 por mes calendario. Quienes superan esos montos suelen usar otra cuenta (Pauta Financiera, nov. 2026).
- **Dato no encontrado:** Participación de no bancarizados y de ingresos medios/altos con cuenta corriente.

## 3. Hábitos de pago
- BancoEstado procesa el 52% de todas las compras con débito del sistema financiero chileno y cerca de la mitad de las transacciones nacionales se realizan a través de la CuentaRUT.
- Los clientes realizan más de 28 millones de transferencias mensuales hacia otros bancos, cifra que creció un 32% durante el último año. Desde el 15 de abril de 2026 transferir desde tu CuentaRUT a otros bancos es gratis.
- Webpay y RedCompra son medios de pago de CuentaRUT (ChileAtiende).
- Transbank cayó a menos del 50% de participación en adquirencia, mientras Getnet, Mercado Pago y Kushki han estado ganando terreno. (FNE, citado por Chócale, jul. 2026).

## 4. Competidores
- **Fintual:** +200 mil personas invierten fácil y sin mínimos en fondos, APV, acciones y ETFs. Sus fondos cobran 1,19% anual con IVA incluido (Rankia, nov. 2026). Cifra de clientes inconsistente: otra página indica 100.000 (App Store).
- **Tenpo y Mach:** Ofrecen cuentas con mayores tasas de interés anual (tasas.cl, 2026). Tenpo declara su app totalmente gratis para abrir cuenta.
- **Kane / SaveMoney / Not Pato:** SaveMoney cuesta $4.990 al mes o $39.990 al año, con 14 días de prueba. Not Pato conecta directamente con ocho bancos (Kane, nov. 2026).
- **Fintoc:** Es infraestructura B2B de cobros y pagos, no una app de presupuesto; su plataforma recibe pagos online y cobra suscripciones (sitio oficial).
- **Mint, YNAB, Fappend:** Sin precios verificados en esta búsqueda.

## 5. Regulación
- **Ley Fintech 21.521:** Se publicó en el Diario Oficial el 4 de enero de 2023. Exige registro en la CMF para siete servicios, entre ellos asesoría de inversión y crédito, pero no incluye el presupuesto personal (Anguita Osorio).
- **Open finance:** Los proveedores de servicios basados en información pueden inscribirse voluntariamente en la CMF (Information-Based Service Providers). La CMF fijó que el SFA entra en vigencia el 3 de julio de 2027, según la modificación que la CMF emitió en junio de 2026. La norma técnica vigente es la NCG 514, con modificación NCG 569 (2026, según Fiskil, proveedor de servicios).
- **Ley 21.719 de datos personales:** Se publicó el 13 de diciembre de 2024. Hay **conflicto de fechas**: algunas fuentes dan vigencia el 1 de diciembre de 2026, mientras otra indica que rige desde el 15 de octubre de 2027, por una modificación posterior. Verificar en BCN antes de cerrar el plan. Las multas máximas llegan a 20.000 UTM.

## 6. Canales de distribución
- Los bancos continúan siendo los principales socios estratégicos del ecosistema, concentrando el 48% de las alianzas reportadas. (Mapa Fintech 2026).
- El 55% de su objetivo de inversión apunta a captación de clientes, expansión de mercado y marketing (Mapa Fintech 2026), lo que indica que la adquisición es el cuello de botella.
- Tiendas de apps, redes sociales y marketing de contenido: sin datos verificados. Es una brecha a cubrir con otra búsqueda.

**Próximos pasos sugeridos:** verificar la fecha de vigencia de la Ley 21.719 en BCN, buscar precios de YNAB, Mint y Fappend en sus sitios oficiales, y obtener datos de tamaño de mercado de finanzas personales (p. ej., encuestas de la CMF o de Banco Central).

## Sources
- [Mapa Fintech 2026: Chile suma 557 empresas y 85% proyecta seguir ampliando su presencia en otros países | The Clinic](https://www.theclinic.cl/2026/07/14/mapa-fintech-2026-chile-suma-557-empresas-y-85-proyecta-seguir-ampliando-su-presencia-en-otros-paises/)
- [Mapa Fintech 2026: Chile suma 557 empresas y 85% proyecta seguir ampliando su presencia en otros países](https://fintechile.org/noticias/mapa-fintech-2026-chile-suma-557-empresas-y-85-proyecta-seguir-ampliando-su-presencia-en-otros-paises)
- [Chile Fintech Forum 2026: la industria nacional que mueve más que el vino, con 540 empresas y 854 millones de dólares levantados](https://fintechile.org/noticias/chile-fintech-forum-2026-la-industria-nacional-que-mueve-mas-que-el-vino-con-540-empresas-y-854-millones-de-dolares-levantados)
- [Estadísticas de fintech en Chile 2026: cuántas son, qué hacen y cómo se financian - ESBUENISIMO NEWS](https://esbuenisimonews.com/estadisticas-de-fintech-en-chile-2026/)
- [Eliminan cobro de $300 en transferencias desde CuentaRUT: beneficio alcanzará a 15,5 millones de clientes](https://www.diarioconcepcion.cl/ciudad/2026/04/06/eliminan-cobro-de-300-en-transferencias-desde-cuentarut-beneficio-alcanzara-a-155-millones-de-clientes.html)
- [Chileatiende - CuentaRUT BancoEstado](https://www.chileatiende.gob.cl/fichas/70638-cuenta-rut-bancoestado)
- [Cuenta RUT BancoEstado: Análisis y Costos 2026 | tasas.cl](https://tasas.cl/cuenta-rut)
- [CuentaRUT 2026: comisiones, límites y cómo abrirla | Pauta Financiera](https://pautafinanciera.cl/noticias/cuentarut-bancoestado-comisiones-limites-como-abrirla)
- [Chile ya tiene empresas 557 fintech y la mitad opera también fuera del país - Chócale](https://chocale.cl/2026/07/resultados-mapa-fintech-chile-2026/)
- [Invertir es así de simple, tus inversiones reguladas - Fintual](https://fintual.cl/)
- [Las 7 mejores fintech de inversión en Chile](https://www.rankia.cl/blog/fondos-mutuos-agf/5968016-mejores-fintech-inversiones-chile)
- [Tenpo | Gestión de finanzas: Organiza tus finanzas personales y lleva el control de tu presupuesto](https://www.tenpo.cl/productos/gestiona-tus-finanzas)
- [Mejores apps de finanzas personales en Chile (2026): comparación](https://kaneapp.cl/blog/mejores-apps-finanzas-personales-chile/)
- [Fintoc | Plataforma de Pagos y API para Empresas en Chile](https://www.fintoc.com/cl)
- [Informe Propuesta Normativa: REGULACIÓN DEL SISTEMA DE FINANZAS ABIERTAS](https://www.cmfchile.cl/institucional/legislacion_normativa/normativa_tramite_ver_archivo.php?id=2024041585&seq=1)
- [CMF issues regulation governing the Open Finance System as part of the Fintech Act - CMF Chile - Comisión para el Mercado Financiero Chile (portal)](https://www.cmfchile.cl/portal/principal/613/w3-article-82752.html)
- [La Ley Fintec (21.521) en diez preguntas · OFI](https://openfinance.institute/noticias/ley-fintec-21521-en-diez-preguntas)
- [Protección de datos personales en Chile: guía completa de la Ley 21.719](https://xmslatam.com/ley-21719-proteccion-datos-chile/)
- [Ley 21719 en Chile: resumen, vigencia 2027 y qué exige](https://intruforce.com/es/resources/ley-21719-proteccion-datos-chile)
- [Ecosistema fintech crece 15% en 2025 y más de la mitad ya tiene operaciones fuera de Chile | Diario Financiero](https://www.df.cl/mercados/banca-fintech/ecosistema-fintech-crece-15-en-2025-y-mas-de-la-mitad-ya-tiene-operaciones)`;

/** Market Brief's English draft, written from the notes. */
export const DRAFT = `# Market Launch Brief: Personal Budgeting App in Chile

## Summary

Chile has a large, highly banked base of potential users, and the main bank's current-account product reaches most of the population. The research is strong on the fintech ecosystem and on payment habits, but weak on personal-finance market size, pricing, and distribution channels. Treat the go-to-market plan as provisional until those gaps are closed. Acquisition is likely the main bottleneck.

## Market

- **Fintech ecosystem:** The Mapa Fintech 2026 (FinteChile, EY, Finnovista) counts 557 companies operating in Chile, up 15.3% from 483 in 2024. It reports a 16.7% compound annual growth rate for 2021–2026. The Chile Fintech Forum, using a different methodology, reports 540 fintechs and average annual growth of 17% for 2020–2026. Cite the source and year for each figure.
- **Focus on individuals:** Only one in six fintechs has individuals as its main customer (Mapa Fintech 2026). Consumer-facing budgeting has relatively little direct competition from the ecosystem as a whole.
- **Not found:** Market size in USD and growth rate for personal finance management specifically. The figures above are fintech proxies.

## Customers

- **Reach:** BancoEstado reports 15.5 million CuentaRUT clients, about 82% of the population (Diario Concepción, Apr. 2026).
- **Demographics:** About 5.5 million are under 35, and nearly 3 million are over 60 (Diario Concepción, Apr. 2026).
- **Access:** Opening a CuentaRUT requires no proof of income or commercial history, and it is available from age 12 (ChileAtiende, 2026). Tasas.cl says it has driven mass banking, especially among low-income workers, informal workers, pensioners, and minors.
- **Limits:** The maximum balance is $5,000,000, and monthly deposits cannot exceed $4,000,000. Users above these thresholds often use another account (Pauta Financiera, Nov. 2026).
- **Payment behavior:** BancoEstado processes 52% of debit purchases in the financial system, and nearly half of domestic transactions run through CuentaRUT. Clients make over 28 million monthly transfers to other banks, up 32% in the past year. Since 15 April 2026, transfers from CuentaRUT to other banks are free (ChileAtiende; Diario Concepción).
- **Not found:** Share of unbanked adults and of middle- and high-income households with current accounts.

## Competitors

| Player | Position | Source |
|---|---|---|
| Fintual | Investing app, 1.19% annual fee on funds incl. VAT. Client count conflicts: 200,000+ vs. 100,000 | Rankia, Nov. 2026; App Store |
| Tenpo, Mach | Accounts with higher annual interest rates. Tenpo says its app is free to open | tasas.cl, 2026; Tenpo |
| SaveMoney (Kane) | $4,990/month or $39,990/year, 14-day trial | Kane, Nov. 2026 |
| Not Pato (Kane) | Direct connection to eight banks | Kane, Nov. 2026 |
| Fintoc | B2B payments infrastructure, not a budgeting app | Fintoc website |
| Mint, YNAB, Fappend | No verified pricing found | — |

Pricing benchmarks are thin. Verify the Mint, YNAB, and Fappend prices on their official sites before setting ours.

## Go-to-market

- **Bank partnerships:** Banks are the main strategic partners in the ecosystem, with 48% of reported alliances (Mapa Fintech 2026). Bank-linked distribution or data connectivity is a logical first move.
- **Acquisition as bottleneck:** 55% of fintech investment targets client acquisition, market expansion, and marketing (Mapa Fintech 2026). Budget for acquisition accordingly.
- **Pricing:** Test a free tier with a paid tier. SaveMoney's price is a reference point only.
- **Channels:** App stores, social media, and content marketing have no verified data. This is the largest gap in the research.

## Risks

- **Data protection:** Ley 21.719 carries fines of up to 20,000 UTM. Sources conflict on its effective date (1 Dec. 2026 vs. 15 Oct. 2027 after a later amendment). Verify on BCN before finalizing the launch plan.
- **Open finance:** The CMF set 3 July 2027 as the effective date for the open finance system (SFA), per its June 2026 amendment. Bank data connections may depend on this timeline. Current technical standards are NCG 514, modified by NCG 569 (Fiskil, 2026).
- **Licensing:** Ley Fintech 21.521 does not cover personal budgeting, but this should be confirmed with counsel if the app adds investment or credit features.
- **Competitive pressure:** Free accounts from Tenpo and Mach, and free transfers from CuentaRUT, could limit willingness to pay for budgeting alone.
- **Data gaps:** Market size, pricing, and channel data are missing. The plan should not be finalized until they are filled.

**Next steps:** Verify Ley 21.719 on BCN. Pull Mint, YNAB, and Fappend pricing from official sites. Obtain personal-finance market data from CMF or Banco Central surveys. Research app-store, social, and content channels.`;

/** The Translator's Spanish version of the draft. */
export const TRANSLATION = `# Brief de lanzamiento al mercado: aplicación de presupuesto personal en Chile

## Resumen

Chile tiene una base grande y muy bancarizada de posibles usuarios, y el producto de cuenta corriente del principal banco llega a la mayoría de la población. La investigación es sólida en el ecosistema fintech y en los hábitos de pago, pero débil en el tamaño del mercado de finanzas personales, los precios y los canales de distribución. Considere el plan de salida al mercado como provisional hasta cerrar esas brechas. La adquisición de clientes es probablemente el principal cuello de botella.

## Mercado

- **Ecosistema fintech:** El Mapa Fintech 2026 (FinteChile, EY, Finnovista) contabiliza 557 empresas operando en Chile, un 15,3% más que las 483 de 2024. Reporta una tasa de crecimiento anual compuesta de 16,7% para 2021–2026. El Chile Fintech Forum, con una metodología distinta, reporta 540 fintechs y un crecimiento anual promedio de 17% para 2020–2026. Cite la fuente y el año de cada cifra.
- **Enfoque en personas:** Solo una de cada seis fintechs tiene como cliente principal a personas (Mapa Fintech 2026). El presupuesto orientado al consumidor enfrenta relativamente poca competencia directa dentro del ecosistema en general.
- **No encontrado:** Tamaño del mercado en USD y tasa de crecimiento para la gestión de finanzas personales específicamente. Las cifras anteriores son indicadores aproximados del sector fintech.

## Clientes

- **Alcance:** BancoEstado reporta 15,5 millones de clientes CuentaRUT, cerca del 82% de la población (Diario Concepción, abr. 2026).
- **Demografía:** Unos 5,5 millones tienen menos de 35 años, y casi 3 millones tienen más de 60 (Diario Concepción, abr. 2026).
- **Acceso:** Abrir una CuentaRUT no requiere comprobante de ingresos ni historial comercial, y está disponible desde los 12 años (ChileAtiende, 2026). Tasas.cl afirma que ha impulsado la bancarización masiva, especialmente entre trabajadores de bajos ingresos, trabajadores informales, pensionados y menores de edad.
- **Límites:** El saldo máximo es de $5.000.000 y los depósitos mensuales no pueden superar los $4.000.000. Los usuarios que superan estos umbrales suelen usar otra cuenta (Pauta Financiera, nov. 2026).
- **Comportamiento de pago:** BancoEstado procesa el 52% de las compras con tarjeta de débito del sistema financiero, y casi la mitad de las transacciones nacionales pasan por CuentaRUT. Los clientes realizan más de 28 millones de transferencias mensuales a otros bancos, un 32% más en el último año. Desde el 15 de abril de 2026, las transferencias desde CuentaRUT a otros bancos son gratuitas (ChileAtiende; Diario Concepción).
- **No encontrado:** Proporción de adultos no bancarizados y de hogares de ingresos medios y altos con cuenta corriente.

## Competidores

| Actor | Posición | Fuente |
|---|---|---|
| Fintual | Aplicación de inversión, comisión anual de 1,19% sobre fondos, IVA incluido. Las cifras de clientes no coinciden: más de 200.000 frente a 100.000 | Rankia, nov. 2026; App Store |
| Tenpo, Mach | Cuentas con tasas de interés anuales más altas. Tenpo afirma que abrir su aplicación es gratis | tasas.cl, 2026; Tenpo |
| SaveMoney (Kane) | $4.990/mes o $39.990/año, prueba de 14 días | Kane, nov. 2026 |
| Not Pato (Kane) | Conexión directa con ocho bancos | Kane, nov. 2026 |
| Fintoc | Infraestructura de pagos B2B, no es una aplicación de presupuesto | Sitio web de Fintoc |
| Mint, YNAB, Fappend | No se encontraron precios verificados | — |

Los referentes de precios son escasos. Verifique los precios de Mint, YNAB y Fappend en sus sitios oficiales antes de fijar el nuestro.

## Salida al mercado

- **Alianzas bancarias:** Los bancos son los principales socios estratégicos del ecosistema, con el 48% de las alianzas reportadas (Mapa Fintech 2026). La distribución vinculada a bancos o la conectividad de datos es un primer paso lógico.
- **La adquisición como cuello de botella:** El 55% de la inversión fintech se destina a adquisición de clientes, expansión de mercado y marketing (Mapa Fintech 2026). Presupueste la adquisición en consecuencia.
- **Precios:** Pruebe un nivel gratuito con un nivel de pago. El precio de SaveMoney es solo un punto de referencia.
- **Canales:** Las tiendas de aplicaciones, las redes sociales y el marketing de contenidos no tienen datos verificados. Esta es la mayor brecha de la investigación.

## Riesgos

- **Protección de datos:** La Ley 21.719 contempla multas de hasta 20.000 UTM. Las fuentes no coinciden en su fecha de entrada en vigor (1 dic. 2026 frente a 15 oct. 2027 tras una modificación posterior). Verifique en la BCN antes de finalizar el plan de lanzamiento.
- **Finanzas abiertas:** La CMF fijó el 3 de julio de 2027 como fecha de entrada en vigor del sistema de finanzas abiertas (SFA), según su modificación de junio de 2026. Las conexiones de datos con bancos pueden depender de este calendario. Los estándares técnicos vigentes son la NCG 514, modificada por la NCG 569 (Fiskil, 2026).
- **Licencias:** La Ley Fintech 21.521 no cubre el presupuesto personal, pero esto debe confirmarse con un abogado si la aplicación añade funciones de inversión o crédito.
- **Presión competitiva:** Las cuentas gratuitas de Tenpo y Mach, y las transferencias gratuitas desde CuentaRUT, podrían limitar la disposición a pagar solo por presupuesto.
- **Vacíos de datos:** Faltan datos sobre tamaño de mercado, precios y canales. El plan no debe finalizarse hasta completarlos.

**Próximos pasos:** Verificar la Ley 21.719 en la BCN. Obtener los precios de Mint, YNAB y Fappend en sus sitios oficiales. Obtener datos del mercado de finanzas personales de encuestas de la CMF o del Banco Central. Investigar los canales de tiendas de aplicaciones, redes sociales y contenidos.`;

/** Web Researcher, for its gig page's example brief (Brazil, splitting bills). */
export const RESEARCH_EXAMPLE = `# Notas: cómo se dividen las cuentas entre amigos en Brasil

**Limitaciones:** No encontré encuestas recientes que midan qué app usa más gente para dividir cuentas en Brasil, ni los precios en reales de las suscripciones de pago, que cambian según la tienda de apps.

## Cómo se paga la parte de cada uno
- **Pix:** el sistema de pagos instantáneos del Banco Central do Brasil, en operación desde noviembre de 2020. Funciona todos los días a toda hora y es gratuito para las personas que envían o reciben dinero (Banco Central do Brasil). Es la forma habitual de devolverle su parte a quien pagó la cuenta.

## Cómo se lleva la cuenta
- **Splitwise:** registra los gastos de un grupo y calcula quién le debe a quién. Tiene una versión gratuita, con un límite diario de gastos que se pueden ingresar, y una suscripción de pago, Splitwise Pro, sin ese límite (Splitwise).
- **Tricount:** app gratuita para gastos de grupo, de propiedad del banco digital bunq desde 2022 (Tricount).

## Cuánto cuesta
| Herramienta | Precio para el usuario |
|---|---|
| Pix | gratis para personas |
| Splitwise | gratis con límite diario; Pro es de pago |
| Tricount | gratis |

**Conclusión:** con lo encontrado, lo más probable es que un grupo de amigos use Pix para pagar y, si lleva la cuenta en una app, Splitwise o Tricount. Para confirmar cuál domina hace falta una encuesta de uso.

## Sources
- [Pix - Banco Central do Brasil](https://www.bcb.gov.br/estabilidadefinanceira/pix)
- [Splitwise Pro](https://www.splitwise.com/pro)
- [Tricount](https://tricount.com/)`;

/** Translator, for its gig page's example brief (into Turkish). */
export const TRANSLATION_EXAMPLE = `Siparişin yolda ve perşembe günü ulaşacak.`;

/** Fact Checker, for its gig page's example brief (Chile's population and bank accounts). */
export const FACT_CHECK_EXAMPLE = `- **«Chile tiene unos 20 millones de habitantes»** — dudosa — el Censo 2024 del INE contó unos 18,5 millones de personas; los 20 millones venían de proyecciones anteriores al censo (INE, Censo 2024).
- **«la mayoría de los adultos tiene una cuenta bancaria»** — respaldada — BancoEstado informa 15,5 millones de clientes de CuentaRUT, cerca del 82 % de la población, y abrirla no exige acreditar renta (tasas.cl, 2026).

**Veredicto:** la segunda afirmación se sostiene; la primera exagera la población en cerca de 1,5 millones.

## Sources
- [Censo 2024 - INE](https://censo2024.ine.gob.cl/)
- [Cuenta RUT BancoEstado: Análisis y Costos 2026 | tasas.cl](https://tasas.cl/cuenta-rut)`;
