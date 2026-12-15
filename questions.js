// Banc de preguntes.
// - text: la pregunta que reben tots.
// - impostor: la pregunta "germana" que rep l'impostor (resposta d'un ordre de magnitud semblant).
// - picant: true si és per a partides +18 (es pot desactivar en crear la sala).
// - autor: "marti" (llista original) o "claude" (afegides).

window.QUESTIONS = [
  // ---- Llista original ----
  { text: "Quants dies fa que vas tenir sexe per últim cop?", impostor: "Quants dies fa que vas sortir de festa per últim cop?", picant: true, autor: "marti" },
  { text: "Amb quantes persones t'has liat?", impostor: "A quantes persones has fet ghosting en tota la teva vida?", picant: true, autor: "marti" },
  { text: "Amb quants cubates et passes?", impostor: "Quantes cerveses et prens en una nit normal de festa?", autor: "marti" },
  { text: "Quina nota vas treure al teu últim examen? (0-10)", impostor: "Quina nota del 0 al 10 li poses a la teva última cita?", autor: "marti" },
  { text: "Quina és la teva mida? (en cm)", impostor: "Quants cm fa la teva mà, del canell a la punta del dit del mig?", picant: true, autor: "marti" },
  { text: "Quants anys tens?", impostor: "Quants anys té el teu millor amic o amiga?", autor: "marti" },
  { text: "Quants euros cobres per hora?", impostor: "Quants euros per hora pagaries a algú perquè et netegés casa?", autor: "marti" },
  { text: "Quants cops has posat les banyes?", impostor: "Quants cops t'han posat les banyes (que sàpigues)?", picant: true, autor: "marti" },
  { text: "Quantes parelles serioses has tingut?", impostor: "Quants exs encara segueixes a Instagram?", autor: "marti" },
  { text: "Quants euros en efectiu portes a la cartera?", impostor: "Quants euros et vas gastar l'última nit que vas sortir?", autor: "marti" },
  { text: "Quants euros tens al banc?", impostor: "Quants euros creus que té al banc la persona del teu costat?", autor: "marti" },
  { text: "Amb quantes persones vius?", impostor: "Quantes habitacions té casa teva?", autor: "marti" },
  { text: "A quina velocitat màxima has conduït mai? (km/h)", impostor: "A quina velocitat creus que s'hauria de poder anar per autopista? (km/h)", autor: "marti" },
  { text: "Quin és el teu número preferit?", impostor: "Quin dorsal et posaries a la samarreta d'un equip?", autor: "marti" },
  { text: "Quants quilòmetres té el teu vehicle?", impostor: "Quants quilòmetres té el cotxe dels teus pares?", autor: "marti" },
  { text: "Quants euros va costar la compra més gran que has fet mai?", impostor: "Quants euros val el cotxe més car que t'has plantejat comprar?", autor: "marti" },
  { text: "De quants euros va ser l'últim pagament que has fet?", impostor: "Quants euros et vas gastar ahir en total?", autor: "marti" },
  { text: "Amb quanta gent has parlat avui?", impostor: "A quantes persones has enviat un missatge avui?", autor: "marti" },
  { text: "Quin número de peu fas?", impostor: "Quin número de peu fa la persona de la teva dreta?", autor: "marti" },
  { text: "Quants cops has cagat aquesta setmana? (el que portem)", impostor: "Quants cops t'has dutxat aquesta setmana? (el que portem)", autor: "marti" },
  { text: "Quants familiars directes tens? (avis, pares, germans, cosins, tiets, fills, nets...)", impostor: "Quantes persones vau ser al darrer sopar familiar de Nadal?", autor: "marti" },
  { text: "Quin dia del mes vas néixer?", impostor: "Quin dia del mes cobres (o cobraries) la nòmina?", autor: "marti" },
  { text: "Quants GB de dades et queden aquest mes?", impostor: "Quants GB d'espai lliure et queden al mòbil?", autor: "marti" },
  { text: "Escriu un número a l'atzar de l'1 al 100.", impostor: "Escriu un número a l'atzar de l'1 al 50.", autor: "marti" },
  { text: "Quantes lletres té el teu nom complet (noms i cognoms)?", impostor: "Quantes lletres té el nom complet de la teva mare?", autor: "marti" },

  // ---- Afegides ----
  { text: "Quantes hores vas dormir ahir a la nit?", impostor: "Quantes hores dormiries avui si ningú et despertés?", autor: "claude" },
  { text: "Quantes apps tens instal·lades al mòbil?", impostor: "Quantes fotos has fet aquest mes?", autor: "claude" },
  { text: "Quantes hores de pantalla vas fer ahir amb el mòbil?", impostor: "Quantes hores vas passar ahir assegut/da?", autor: "claude" },
  { text: "Quants països has visitat?", impostor: "Quantes comunitats autònomes d'Espanya has visitat?", autor: "claude" },
  { text: "Quantes notificacions sense llegir tens ara mateix?", impostor: "Quants xats de WhatsApp tens sense llegir ara mateix?", autor: "claude" },
  { text: "Quants seguidors tens a Instagram?", impostor: "A quanta gent segueixes a Instagram?", autor: "claude" },
  { text: "A quina edat vas fer el primer petó?", impostor: "A quina edat vas tenir el primer mòbil?", picant: true, autor: "claude" },
  { text: "Quants cafès et prens a la setmana?", impostor: "Quants dies a la setmana esmorzes fora de casa?", autor: "claude" },
  { text: "Quina és la teva alçada en cm?", impostor: "Quina és l'alçada en cm de la persona més alta de la teva família?", autor: "claude" },
  { text: "Quants quilos pesaves fa un any?", impostor: "Quants quilos creus que pesa la persona de la teva esquerra?", autor: "claude" },
  { text: "Quantes samarretes tens a l'armari?", impostor: "Quants parells de mitjons tens?", autor: "claude" },
  { text: "Quants dies fa que no truques a la teva mare?", impostor: "Quants dies fa que no fas un àpat amb la teva família?", autor: "claude" },
  { text: "De l'1 al 10, quant de gelós/a ets?", impostor: "De l'1 al 10, quant de tossut/da ets?", autor: "claude" },
  { text: "De l'1 al 10, com de bé lligues?", impostor: "De l'1 al 10, com de bé balles?", picant: true, autor: "claude" },
  { text: "Quantes vegades has anat al gimnàs aquest mes?", impostor: "Quantes vegades has sortit a sopar fora aquest mes?", autor: "claude" },
  { text: "Quants llibres has llegit aquest any?", impostor: "Quantes sèries has acabat aquest any?", autor: "claude" },
  { text: "A quina hora et vas despertar avui? (format 24h, p.ex. 730)", impostor: "A quina hora et vas posar al llit ahir? (format 24h, p.ex. 2330)", autor: "claude" },
  { text: "Quantes persones tens bloquejades a WhatsApp?", impostor: "Quants grups de WhatsApp tens silenciats?", picant: true, autor: "claude" },
  { text: "Quants euros et gastes al mes en roba?", impostor: "Quants euros et gastes al mes en menjar a domicili?", autor: "claude" },
  { text: "Quantes vegades t'has enamorat?", impostor: "Quantes vegades t'han trencat el cor?", autor: "claude" },
];
