import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"tools/geo"))
import regional_building_catalog as catalog

try:
    from pyproj import Transformer
    from shapely.geometry import box, MultiPolygon
except ImportError:
    Transformer=None


@unittest.skipUnless(Transformer is not None, "Requires the geodata toolchain (Shapely 2 and pyproj)")
class RegionalBuildings(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.src=self.root/"fixture.gpkg"
        e,n=Transformer.from_crs(4326,32644,always_xy=True).transform(82.92,55.03)
        self.index=self.root/"selection.sqlite"
        self.summary=self.root/"aggregate.json"
        # Local Z points south. Adjacent roofs touching only at x=20 test the strict area condition.
        coverage={"crs":"EPSG:32644","origin":{"easting":e,"northing":n},"axes":["east","south"],"zones":[]}
        for key,quad in [("novosibirsk",box(-1,-21,20,1)),("reservoir",box(-3,-24,45,7))]:
            coverage["zones"].append({"id":key,"polygons":[[list(quad.exterior.coords)]]})
        self.mask=self.root/"mask.json";self.mask.write_text(json.dumps(coverage))
        self.plan=self.root/"plan.json";self.plan.write_text(json.dumps({"zones":[],"anchorChecks":[{"id":"test","lonLat":[82.92,55.03]}]}))
        db=sqlite3.connect(self.src)
        db.executescript("""CREATE TABLE gpkg_spatial_ref_sys(srs_name TEXT,srs_id INTEGER PRIMARY KEY,organization TEXT,
        organization_coordsys_id INTEGER,definition TEXT,description TEXT);
        CREATE TABLE gpkg_contents(table_name TEXT PRIMARY KEY,data_type TEXT,identifier TEXT,description TEXT,
        min_x REAL,min_y REAL,max_x REAL,max_y REAL,srs_id INTEGER);
        CREATE TABLE gpkg_geometry_columns(table_name TEXT,column_name TEXT,geometry_type_name TEXT,srs_id INTEGER,z INTEGER,m INTEGER);
        INSERT INTO gpkg_spatial_ref_sys VALUES('test',32644,'EPSG',32644,'test','');
        INSERT INTO gpkg_geometry_columns VALUES('building_parts','geom','GEOMETRY',32644,0,0);
        CREATE TABLE building_parts(fid INTEGER PRIMARY KEY,geom BLOB,source_offset INTEGER,height_raw_cm INTEGER,
        height_m REAL,area_m2 REAL,span_east_west_m REAL,span_north_south_m REAL,center_lon REAL,center_lat REAL);
        CREATE VIRTUAL TABLE rtree_building_parts_geom USING rtree(id,minx,maxx,miny,maxy);""")
        geoms=[MultiPolygon([box(e,n,e+4,n+4),box(e+7,n,e+8,n+2)]),box(e+20,n+1,e+28,n+5),box(e+900,n,e+902,n+2)]
        for i,geom in enumerate(geoms,1):
            raw=1 if i==2 else 660
            blob=b"GP\0\1"+struct.pack("<i",32644)+geom.wkb
            x,y,u,v=geom.bounds
            db.execute("INSERT INTO building_parts VALUES(?,?,?,?,?,?,?,?,?,?)",(i,blob,i*17,raw,
                       None if raw==1 else raw/100,geom.area,u-x,v-y,82.92,55.03))
            db.execute("INSERT INTO rtree_building_parts_geom VALUES(?,?,?,?,?)",(i,x,u,y,v))
        db.commit();db.close()

    def run_catalog(self):
        catalog.catalog(argparse.Namespace(gpkg=self.src,index=self.index,summary=self.summary,
                        coverage=self.mask,plan=self.plan,anchor_radius=500,batch=1))

    def export(self,name,after=0,replace=False):
        output=self.root/name
        catalog.export(argparse.Namespace(gpkg=self.src,index=self.index,output=output,region="approvedUnion",
                       after_fid=after,limit=1,max_bytes=512*1024,replace=replace))
        return output

    def test_overlap_null_height_and_exact_paging(self):
        self.run_catalog()
        stats=json.loads(self.summary.read_text())["statistics"]
        self.assertEqual(stats["source"]["parts"],3)
        self.assertEqual(stats["approvedUnion"]["parts"],2)
        self.assertEqual(stats["zone/novosibirsk"]["parts"],1)
        self.assertEqual(stats["zone/reservoir"]["parts"],2)
        self.assertEqual(stats["approvedUnion"]["missingRawValues"],{"1":1})
        self.assertEqual(stats["approvedUnion"]["multipartRecords"],1)
        for fid,after in [(1,0),(2,1)]:
            output=self.export("page"+str(fid)+".gpkg",after)
            db=catalog.readonly(output);src=catalog.readonly(self.src)
            try:
                self.assertEqual(db.execute("SELECT * FROM building_parts").fetchall(),
                                 src.execute("SELECT * FROM building_parts WHERE fid=?",(fid,)).fetchall())
                self.assertEqual(db.execute("PRAGMA application_id").fetchone()[0],0x47504B47)
                self.assertEqual(db.execute("PRAGMA quick_check").fetchone(),("ok",))
                self.assertEqual(json.loads(dict(db.execute("SELECT * FROM extraction_metadata"))["hasMore"]),fid==1)
            finally:
                db.close();src.close()

    def test_wrong_revision_cannot_replace_existing_page(self):
        self.run_catalog()
        output=self.export("page.gpkg")
        before=output.read_bytes()
        with closing(sqlite3.connect(self.src)) as src:
            src.execute("UPDATE building_parts SET source_offset=999 WHERE fid=1")
            src.commit()
        with self.assertRaisesRegex(ValueError,"different source"):
            self.export("page.gpkg",replace=True)
        self.assertEqual(output.read_bytes(),before)


if __name__=="__main__":
    unittest.main()
