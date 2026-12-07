const devices = [
  ['Alliteration','Mehrere benachbarte Wörter beginnen mit demselben Laut.','Flinke Füchse folgen Fährten.'],
  ['Anapher','Ein Wort oder eine Wortgruppe wird am Anfang aufeinanderfolgender Sätze oder Verse wiederholt.','Heute schreiben wir. Heute lesen wir. Heute tragen wir vor.'],
  ['Antithese','Zwei gegensätzliche Gedanken oder Begriffe werden einander gegenübergestellt.','Draußen herrschte Krieg, drinnen herrschte Frieden.'],
  ['Chiasmus','Die Satzglieder zweier Satzteile sind über Kreuz angeordnet: A–B, B–A.','Groß war der Jubel, die Trauer war klein.'],
  ['Euphemismus','Ein unangenehmer Sachverhalt wird durch eine mildere Bezeichnung beschönigt.','Das Unternehmen spricht von einer „Personalanpassung“, obwohl es Stellen streicht.'],
  ['Ironie','Der Zusammenhang zeigt, dass das Gegenteil des Gesagten gemeint ist.','Beim Blick auf den verpassten Bus sagt sie: „Na, das hat ja hervorragend geklappt!“'],
  ['Klimax','Mehrere Ausdrücke oder Aussagen steigern sich stufenweise.','Er flüsterte, sprach und schrie.'],
  ['Metapher','Ein Ausdruck wird bildlich aus einem anderen Bedeutungsbereich übertragen.','Nach den Ferien lag ein Berg von Aufgaben auf meinem Schreibtisch.'],
  ['Metonymie','Ein Ausdruck wird durch einen anderen ersetzt, der sachlich eng mit ihm verbunden ist.','In den Ferien las sie Schiller. Gemeint sind seine Werke.'],
  ['Neologismus','Ein Wort wird neu gebildet oder erhält eine neue Bedeutung.','Den kleinen Platz am Fenster nennt sie ihr „Lesenestchenland“.'],
  ['Oxymoron','Zwei Wörter mit scheinbar unvereinbaren Bedeutungen werden direkt miteinander verbunden.','Nach dem Abschied blieb eine bittersüße Erinnerung.'],
  ['Paradoxon','Eine Aussage wirkt widersprüchlich, kann aber bei genauerem Nachdenken sinnvoll sein.','Wer allen gefallen will, gefällt am Ende niemandem.'],
  ['Parallelismus','Mehrere Sätze oder Satzteile haben denselben grammatischen Aufbau.','Mara öffnet die Tür, Ben schließt das Fenster.'],
  ['Personifikation','Tieren, Dingen oder abstrakten Begriffen werden menschliche Eigenschaften oder Handlungen zugeschrieben.','Der alte Vorhang verbeugte sich im Wind.'],
  ['Rhetorische Frage','Eine Frage drückt eine Aussage aus, ohne eine wirkliche Antwort zu erwarten.','Wer würde sich über einen freien Tag beschweren?'],
  ['Symbol','Ein konkretes Zeichen steht über seine wörtliche Bedeutung hinaus für eine Idee.','Die weiße Fahne steht für die Aufgabe des Kampfes.'],
  ['Synästhesie','Eindrücke aus verschiedenen Sinnesbereichen werden sprachlich miteinander verbunden.','Ihre Stimme hatte eine samtweiche Klangfarbe.'],
  ['Tautologie','Derselbe Inhalt wird mit gleichbedeutenden Ausdrücken doppelt gesagt.','Wir kamen heil und unversehrt zurück.'],
  ['Vergleich','Zwei Dinge werden durch eine gemeinsame Eigenschaft miteinander verknüpft, oft mit „wie“ oder „als“.','Das Boot glitt lautlos wie ein Schatten über den See.']
];

export function stylisticQuestions(level) {
  return devices.flatMap(([answer,definition,example],index) => {
    const offsets = level === 1 ? [1,5] : level === 2 ? [1,5,11] : [1,7,13];
    const options = [answer,...offsets.map(offset => devices[(index+offset)%devices.length][0])];
    return [
      {type:'grammar',word:answer,prompt:'Welches Stilmittel ist gemeint? ' + definition,answer,options,explanation:definition},
      {type:'grammar',word:answer,prompt:'Welches Stilmittel erkennst du hier? „' + example + '“',answer,options,explanation:definition}
    ];
  });
}
