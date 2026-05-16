export const architectureXml = `<mxfile host="65bd71144e">
  <diagram id="ride-hailing" name="Ride Hailing System">
    <mxGraphModel dx="1100" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0" background="#0B0F19">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        <mxCell id="grp_clients" value="CLIENTS" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#0F172A;strokeColor=#1E293B;fontColor=#64748B;fontSize=12;fontStyle=1;align=left;verticalAlign=top;spacingLeft=14;spacingTop=8;strokeWidth=1;" vertex="1" parent="1">
          <mxGeometry x="20" y="10" width="1080" height="130" as="geometry"/>
        </mxCell>
        <mxCell id="rider" value="&lt;b&gt;&lt;font color='#38BDF8'&gt;Rider App&lt;/font&gt;&lt;/b&gt;&lt;br&gt;• Request ride&lt;br&gt;• Track driver&lt;br&gt;• Rate + pay" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="50" y="35" width="260" height="90" as="geometry"/>
        </mxCell>
        <mxCell id="driver" value="&lt;b&gt;&lt;font color='#38BDF8'&gt;Driver App&lt;/font&gt;&lt;/b&gt;&lt;br&gt;• GPS stream (4s)&lt;br&gt;• Accept/decline&lt;br&gt;• Navigation" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="800" y="35" width="260" height="90" as="geometry"/>
        </mxCell>
        <mxCell id="gw" value="&lt;b&gt;&lt;font color='#94A3B8'&gt;API Gateway&lt;/font&gt;&lt;/b&gt;&lt;br&gt;Auth (JWT), rate limiting, geo-routing to nearest DC" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=center;verticalAlign=middle;" vertex="1" parent="1">
          <mxGeometry x="20" y="170" width="1080" height="36" as="geometry"/>
        </mxCell>
        <mxCell id="ride" value="&lt;b&gt;&lt;font color='#10B981'&gt;Ride Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;(Trip State Machine)&lt;br&gt;&lt;br&gt;States:&lt;br&gt;requested →&lt;br&gt;matched →&lt;br&gt;driver_en_route →&lt;br&gt;arrived →&lt;br&gt;in_progress →&lt;br&gt;completed →&lt;br&gt;payment_done&lt;br&gt;&lt;br&gt;Compensation:&lt;br&gt;cancel → refund&lt;br&gt;dispute → review" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="40" y="240" width="260" height="280" as="geometry"/>
        </mxCell>
        <mxCell id="loc" value="&lt;b&gt;&lt;font color='#10B981'&gt;Location Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• Ingest 500K GPS updates/s&lt;br&gt;• Update in-mem geospatial index&lt;br&gt;• Publish to Kafka for tracking + analytics" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="370" y="240" width="270" height="130" as="geometry"/>
        </mxCell>
        <mxCell id="match" value="&lt;b&gt;&lt;font color='#10B981'&gt;Matching Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;1. Query geo-index for nearby drivers&lt;br&gt;2. Filter: available, correct vehicle type&lt;br&gt;3. Rank by ETA + rating + acceptance&lt;br&gt;4. Send request to top driver (15s timeout)&lt;br&gt;5. Decline → next candidate&lt;br&gt;6. Accept → create trip&lt;br&gt;&lt;br&gt;Distributed lock:&lt;br&gt;SET driver:lock:{id} NX EX 30&lt;br&gt;(prevent double-match)" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="710" y="240" width="360" height="250" as="geometry"/>
        </mxCell>
        <mxCell id="geo" value="&lt;b&gt;&lt;font color='#10B981'&gt;Geospatial Index&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;In-Memory: QuadTree / H3&lt;br&gt;(2M drivers × 64B = 128 MB)&lt;br&gt;Per-city sharding" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="370" y="400" width="270" height="120" as="geometry"/>
        </mxCell>
        <mxCell id="price" value="&lt;b&gt;&lt;font color='#10B981'&gt;Pricing Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• Surge: demand/supply per H3 cell (30s)&lt;br&gt;• ETA: OSRM / Google Maps&lt;br&gt;• Fare: base + time + dist × surge" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="710" y="520" width="360" height="120" as="geometry"/>
        </mxCell>
        <mxCell id="pay" value="&lt;b&gt;&lt;font color='#10B981'&gt;Payment Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• Charge rider at trip end&lt;br&gt;• Pay driver weekly&lt;br&gt;• Stripe/PSP&lt;br&gt;• Refunds · Split fare" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="40" y="550" width="260" height="130" as="geometry"/>
        </mxCell>
        <mxCell id="notif" value="&lt;b&gt;&lt;font color='#10B981'&gt;Notification Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• Push: &amp;quot;Driver arriving in 3m&amp;quot;&lt;br&gt;• SMS: trip receipt&lt;br&gt;• Rider ↔ Driver match notifs&lt;br&gt;• APNs + FCM" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="370" y="550" width="270" height="130" as="geometry"/>
        </mxCell>
        <mxCell id="maps" value="&lt;b&gt;&lt;font color='#10B981'&gt;Map / Route Service&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• OSRM / Google Maps Directions&lt;br&gt;• ETA computation&lt;br&gt;• Live traffic from driver GPS aggregation" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="710" y="670" width="360" height="120" as="geometry"/>
        </mxCell>
        <mxCell id="grp_data" value="DATA LAYER" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#0F172A;strokeColor=#1E293B;fontColor=#64748B;fontSize=12;fontStyle=1;align=left;verticalAlign=top;spacingLeft=14;spacingTop=8;strokeWidth=1;" vertex="1" parent="1">
          <mxGeometry x="20" y="820" width="1080" height="200" as="geometry"/>
        </mxCell>
        <mxCell id="pg" value="&lt;b&gt;&lt;font color='#60A5FA'&gt;PostgreSQL&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• trips · users&lt;br&gt;• payments&lt;br&gt;• driver profiles&lt;br&gt;• vehicles · regions" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="50" y="855" width="250" height="140" as="geometry"/>
        </mxCell>
        <mxCell id="redis" value="&lt;b&gt;&lt;font color='#F87171'&gt;Redis&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• Driver loc (GeoSet)&lt;br&gt;• Session&lt;br&gt;• Surge cache per H3 cell&lt;br&gt;• Driver lock (match-guard)" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="380" y="855" width="260" height="140" as="geometry"/>
        </mxCell>
        <mxCell id="kafka" value="&lt;b&gt;&lt;font color='#22D3EE'&gt;Kafka&lt;/font&gt;&lt;/b&gt;&lt;br&gt;&lt;br&gt;• driver-location&lt;br&gt;• trip-events&lt;br&gt;• payment-events · push-notif&lt;br&gt;&lt;br&gt;→ Analytics · Fraud · ETA model" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#1E293B;strokeColor=#334155;fontColor=#CBD5E1;fontSize=12;spacing=8;strokeWidth=1;align=left;verticalAlign=top;" vertex="1" parent="1">
          <mxGeometry x="720" y="855" width="340" height="140" as="geometry"/>
        </mxCell>
        <mxCell id="e1" value="REST + WS" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;fontColor=#64748B;fontSize=10;labelBackgroundColor=#0B0F19;" edge="1" parent="1" source="rider" target="gw">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e2" value="WebSocket (loc)" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;fontColor=#64748B;fontSize=10;labelBackgroundColor=#0B0F19;" edge="1" parent="1" source="driver" target="gw">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="gw" target="ride">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="gw" target="loc">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="gw" target="match">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="loc" target="geo">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="ride" target="pay">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="ride" target="notif">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;orthogonalLoop=1;rounded=0;jettySize=auto;html=1;strokeColor=#38BDF8;strokeWidth=1.5;endArrow=block;endFill=1;endSize=5;dashed=1;dashPattern=8 4;flowAnimation=1;" edge="1" parent="1" source="ride" target="maps">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>`;
