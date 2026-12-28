#include "pdf.h"
#include "graphite.h"
#include <fpdf_edit.h>
#include <fpdf_save.h>
#include <QCryptographicHash>
#include <QSaveFile>
#include <QFileInfo>
#include <QColor>
#include <QPointF>
#include <QRectF>
#include <QJsonObject>
#include <QVector>
#include <cmath>
#include <stdexcept>
namespace {
void require(bool b,const char *msg){if(!b)throw std::runtime_error(msg);}
struct PdfRuntime { PdfRuntime(){FPDF_LIBRARY_CONFIG config{};config.version=2;FPDF_InitLibraryWithConfig(&config);}~PdfRuntime(){FPDF_DestroyLibrary();} };
void init(){static PdfRuntime runtime;}
struct Page {FPDF_PAGE page;~Page(){if(page)FPDF_ClosePage(page);}};
struct Path {FPDF_PAGEOBJECT object=nullptr;~Path(){if(object)FPDFPageObj_Destroy(object);} void insert(FPDF_PAGE p){FPDFPage_InsertObject(p,object);object=nullptr;}};
struct Bitmap {FPDF_BITMAP bitmap;~Bitmap(){if(bitmap)FPDFBitmap_Destroy(bitmap);}};
struct Writer {FPDF_FILEWRITE base{};QSaveFile *file;};
constexpr double pi=3.14159265358979323846;
}
PdfDocument::PdfDocument(const QString &filename):file_(filename){
 init();require(file_.open(QIODevice::ReadOnly)&&file_.size()>0&&file_.size()<=maxBytes,"PDF unavailable or too large");
 require(file_.peek(1024).contains("%PDF-"),"Not a PDF original");
 access_.m_FileLen=static_cast<unsigned long>(file_.size());access_.m_Param=&file_;
 access_.m_GetBlock=[](void *p,unsigned long at,unsigned char *dst,unsigned long n)->int{
   auto f=static_cast<QFile*>(p);if(quint64(at)+n>quint64(f->size())||!f->seek(at))return 0;
   return f->read(reinterpret_cast<char*>(dst),n)==qint64(n)?1:0;
 };
 doc_=FPDF_LoadCustomDocument(&access_,nullptr);
 if(!doc_)throw std::runtime_error("PDF cannot be opened (invalid or password protected)");
 if(count()<1||count()>10000){FPDF_CloseDocument(doc_);doc_=nullptr;throw std::runtime_error("Unsupported page count");}
}
PdfDocument::~PdfDocument(){if(doc_)FPDF_CloseDocument(doc_);}
int PdfDocument::count()const{return doc_?FPDF_GetPageCount(doc_):0;}
QSizeF PdfDocument::size(int index)const{
 FS_SIZEF s{};require(index>=0&&index<count()&&FPDF_GetPageSizeByIndexF(doc_,index,&s),"Invalid PDF page");
 require(std::isfinite(s.width)&&std::isfinite(s.height)&&s.width>0&&s.height>0&&s.width<=14400&&s.height<=14400,"Oversized PDF geometry");return QSizeF(s.width,s.height);
}
QImage PdfDocument::render(int index,int w,int h)const{
 require(index>=0&&index<count(),"Invalid page index");
 // Keep at most one visible raster per delegate, never expand the whole PDF.
 require(w>0&&h>0&&w<=4096&&h<=4096&&qint64(w)*h<=8000000,"PDF raster exceeds memory budget");
 Page p{FPDF_LoadPage(doc_,index)};require(p.page,"Unable to load PDF page");
 QImage image(w,h,QImage::Format_RGB32);require(!image.isNull(),"PDF bitmap allocation failed");image.fill(Qt::white);
 Bitmap b{FPDFBitmap_CreateEx(w,h,FPDFBitmap_BGRx,image.bits(),image.bytesPerLine())};require(b.bitmap,"Unable to initialize PDF raster");
 FPDF_RenderPageBitmap(b.bitmap,p.page,0,0,w,h,0,FPDF_ANNOT);return image;
}
QString PdfDocument::digestFile(const QString &filename){QFile f(filename);require(f.open(QIODevice::ReadOnly)&&f.size()>0&&f.size()<=maxBytes,"File unavailable or too large");QCryptographicHash sha(QCryptographicHash::Sha256);require(sha.addData(&f),"Hash failed");return QString::fromLatin1(sha.result().toHex());}
void PdfDocument::verifiedCopy(const QString &source,const QString &dest,const QString &digest){
 QFile f(source);require(f.open(QIODevice::ReadOnly)&&f.size()>0&&f.size()<=maxBytes,"File unavailable or too large");
 if(QFile::exists(dest)){require(digestFile(dest)==digest,"Conflicting immutable original");return;}
 QSaveFile out(dest);require(out.open(QIODevice::WriteOnly)&&out.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner),"Cannot write PDF");
 QCryptographicHash sha(QCryptographicHash::Sha256);qint64 n=0;
 while(!f.atEnd()){auto chunk=f.read(1024*1024);require(!chunk.isEmpty(),"PDF read failed");n+=chunk.size();require(n<=maxBytes&&out.write(chunk)==chunk.size(),"PDF copy failed");sha.addData(chunk);}
 require(QString::fromLatin1(sha.result().toHex())==digest&&out.commit(),"PDF changed during import");
}
void PdfDocument::exportAnnotated(const QString &dest,const QList<QJsonArray> &strokes,const QList<QImage> &overlays){
 require(strokes.size()==count()&&(overlays.isEmpty()||overlays.size()==count()),"Export page count mismatch");
 exportAnnotatedStreaming(dest,[&](int i){return strokes[i];},[&](int i){return overlays.isEmpty()?QImage():overlays[i];});
}
void PdfDocument::exportAnnotatedStreaming(const QString &dest,const std::function<QJsonArray(int)> &strokeProvider,const std::function<QImage(int)> &overlayProvider){
 require(!QFile::exists(dest)&&QFileInfo(dest).absoluteFilePath()!=QFileInfo(file_).absoluteFilePath(),"Export requires a new file");
 for(int idx=0;idx<count();idx++){
  auto strokes=strokeProvider(idx);auto overlay=overlayProvider(idx);
  if(strokes.isEmpty()&&overlay.isNull())continue;Page p{FPDF_LoadPage(doc_,idx)};require(p.page,"Unable to load PDF page for export");
  auto sz=size(idx);const int w=std::max(1,int(std::round(sz.width()*100))),h=std::max(1,int(std::round(sz.height()*100)));double dim=qMin(sz.width(),sz.height());
  auto map=[&](QPointF v){
   double x,y;require(FPDF_DeviceToPage(p.page,0,0,w,h,0,int(std::round(v.x()*100)),int(std::round(v.y()*100)),&x,&y),"Page coordinate conversion failed");return QPointF(x,y);};
  auto coord=[&](QJsonObject point){return QPointF(point["x"].toDouble()*sz.width(),point["y"].toDouble()*sz.height());};
  auto place=[&](const QImage &picture,QRectF at){
   auto image=picture.convertToFormat(QImage::Format_ARGB32);Bitmap bitmap{FPDFBitmap_CreateEx(image.width(),image.height(),FPDFBitmap_BGRA,image.bits(),image.bytesPerLine())};require(bitmap.bitmap,"Cannot create PDF image layer");Path obj;obj.object=FPDFPageObj_NewImageObj(doc_);require(obj.object,"Cannot allocate PDF overlay");
   FPDF_PAGE list[]={p.page};require(FPDFImageObj_SetBitmap(list,1,obj.object,bitmap.bitmap),"Cannot embed PDF overlay");
   auto bl=map(at.bottomLeft()),br=map(at.bottomRight()),tl=map(at.topLeft());require(FPDFImageObj_SetMatrix(obj.object,br.x()-bl.x(),br.y()-bl.y(),tl.x()-bl.x(),tl.y()-bl.y(),bl.x(),bl.y()),"Cannot align PDF overlay");obj.insert(p.page);
  };
  if(!overlay.isNull())place(overlay,QRectF(QPointF(0,0),sz));
  for(auto val:strokes){
   auto stroke=val.toObject();auto points=stroke["points"].toArray();if(points.isEmpty())continue;
   QColor c(stroke["color"].toString());require(c.isValid(),"Invalid annotation color");auto tool=stroke["tool"].toString();double width=stroke["width"].toDouble()*dim;
   bool marker=tool=="marker"||tool=="highlighter";int alpha=tool=="highlighter"?77:tool=="marker"?173:255;
   if(tool=="pencil"){
    Graphite::Line drawn(stroke["width"].toDouble(),Graphite::pdfPage(sz),c);drawn.add(points.toVariantList());
    if(!drawn.box().isEmpty()){const auto page=drawn.page();const auto b=QRectF(drawn.box());place(drawn.image(),QRectF(b.x()*sz.width()/page.width(),b.y()*sz.height()/page.height(),b.width()*sz.width()/page.width(),b.height()*sz.height()/page.height()));}
    continue;
   }
   Path path;auto move=[&](QPointF raw){auto a=map(raw);if(!path.object)path.object=FPDFPageObj_CreateNewPath(a.x(),a.y());else require(FPDFPath_MoveTo(path.object,a.x(),a.y()),"PDF move failed");require(path.object,"PDF path allocation failed");};
   auto line=[&](QPointF raw){auto a=map(raw);require(FPDFPath_LineTo(path.object,a.x(),a.y()),"PDF line failed");};
   if(marker){
    move(coord(points.first().toObject()));for(int i=1;i<points.size();i++)line(coord(points[i].toObject()));if(points.size()==1)line(coord(points.first().toObject())+QPointF(.01,0));
    require(FPDFPageObj_SetStrokeColor(path.object,c.red(),c.green(),c.blue(),alpha)&&FPDFPageObj_SetStrokeWidth(path.object,width)&&FPDFPageObj_SetLineCap(path.object,1)&&FPDFPageObj_SetLineJoin(path.object,1)&&FPDFPath_SetDrawMode(path.object,FPDF_FILLMODE_NONE,true),"PDF marker style failed");
   }else{
    QPointF prev;double prevR=0;
    auto polygon=[&](const QVector<QPointF> &v){move(v[0]);for(int i=1;i<v.size();i++)line(v[i]);require(FPDFPath_Close(path.object),"PDF polygon close failed");};
    for(int i=0;i<points.size();i++){auto raw=points[i].toObject();auto current=coord(raw);double pr=raw["pressure"].toDouble();double n=tool=="ballpoint"?.85+.3*pr:tool=="fountain"?.2+1.75*std::pow(pr,1.15):qMax(.2,1.5*pr);double radius=width*n/2;
     QVector<QPointF> circle;for(int j=0;j<12;j++){double a=j*2*pi/12;circle.append(current+QPointF(radius*std::cos(a),radius*std::sin(a)));}polygon(circle);
     if(i){auto d=current-prev;double len=std::hypot(d.x(),d.y());if(len>0){QPointF normal(d.y()/len,-d.x()/len);polygon({prev+normal*prevR,current+normal*radius,current-normal*radius,prev-normal*prevR});}}
     prev=current;prevR=radius;
    }
    require(FPDFPageObj_SetFillColor(path.object,c.red(),c.green(),c.blue(),alpha)&&FPDFPath_SetDrawMode(path.object,FPDF_FILLMODE_WINDING,false),"PDF pen style failed");
   }
   path.insert(p.page);
  }
  require(FPDFPage_GenerateContent(p.page),"Cannot generate annotated PDF content");
 }
 QSaveFile file(dest);require(file.open(QIODevice::WriteOnly)&&file.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner),"Cannot create export");
 Writer writer{};writer.file=&file;writer.base.version=1;writer.base.WriteBlock=[](FPDF_FILEWRITE *p,const void *bytes,unsigned long n)->int{return reinterpret_cast<Writer*>(p)->file->write(reinterpret_cast<const char*>(bytes),n)==qint64(n);};
 require(FPDF_SaveAsCopy(doc_,&writer.base,FPDF_NO_INCREMENTAL)&&file.commit(),"PDF export failed");
}
