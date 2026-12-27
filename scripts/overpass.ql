// Box up to 51.356 in the north: the zoo grounds extend beyond 51.354.
// Only multipolygons as relations, otherwise whole bus lines and
// administrative boundaries come along. A single output, so that no object appears twice.
[out:json][timeout:90][bbox:51.343,12.360,51.356,12.380];
relation["type"="multipolygon"]["boundary"!~"."]->.r;
way(r.r)->.m;
way->.b;
(.m; .b;)->.w;
node(w.w)->.wn;
node[~"."~"."]->.tn;
(.r; .w; .wn; .tn;);
out body qt;
