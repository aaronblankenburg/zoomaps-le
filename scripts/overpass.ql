// Box im Norden bis 51.356: das Zoogelände reicht über 51.354 hinaus.
// Nur Multipolygone als Relationen, sonst kommen ganze Buslinien und
// Verwaltungsgrenzen mit. Eine einzige Ausgabe, damit kein Objekt doppelt ist.
[out:json][timeout:90][bbox:51.343,12.360,51.356,12.380];
relation["type"="multipolygon"]["boundary"!~"."]->.r;
way(r.r)->.m;
way->.b;
(.m; .b;)->.w;
node(w.w)->.wn;
node[~"."~"."]->.tn;
(.r; .w; .wn; .tn;);
out body qt;
