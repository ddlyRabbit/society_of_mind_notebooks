#include "inkcanvas.h"
#include "pagepaint.h"
#include <QPainter>
#include <QPainterPath>
#include <QtMath>
#include <algorithm>
InkCanvas::InkCanvas(QQuickItem *p):QQuickPaintedItem(p){
 setAcceptedMouseButtons(Qt::LeftButton);setAcceptTouchEvents(false);setAntialiasing(true);
 connect(this,&InkCanvas::paperChanged,this,[this]{cacheDirty_=true;repaint();});
}
void InkCanvas::setStrokes(const QVariantList &s){
 if(strokes_==s)return;
 // A local append keeps the settled raster; erase/reorder/remote replacement
 // invalidates it. The durable vector list remains the source of truth.
 const bool append=s.size()>strokes_.size()&&std::equal(strokes_.cbegin(),strokes_.cend(),s.cbegin());
 if(!append)cacheDirty_=true;
 strokes_=s;emit strokesChanged();
 if(append&&active_==false&&!previewDamage().isEmpty()&&!cacheDirty_)repaint(previewDamage());else repaint();
}
void InkCanvas::appendStroke(const QVariantMap &stroke){
 strokes_.append(stroke);
 emit strokesChanged();
 const auto damage=previewDamage();
 if(!active_&&!damage.isEmpty()&&!cacheDirty_)repaint(damage);
 else repaint();
}
void InkCanvas::setObjects(const QVariantList &s){if(objects_==s)return;objects_=s;cacheDirty_=true;emit objectsChanged();repaint();}
void InkCanvas::setBackgroundImage(const QImage &s){if(background_.cacheKey()==s.cacheKey())return;background_=s;cacheDirty_=true;emit backgroundChanged();repaint();}
void InkCanvas::beginStylus(QPointF p,qreal pressure,qreal tilt){if(!active_)start(p,pressure,true,tilt);}
void InkCanvas::moveStylus(QPointF p,qreal pressure,qreal tilt){if(active_&&tablet_)sample(p,pressure,true,tilt);}
void InkCanvas::endStylus(){if(active_&&tablet_)finish();}
void InkCanvas::cancelStylus(){auto dirty=previewDamage();bool erase=activeTool_=="erase",fallback=previewFallback_;active_=false;pending_.clear();erased_.clear();clearPreview();if(erase){cacheDirty_=true;repaint();}else if(fallback)repaint();else if(!dirty.isEmpty())repaint(dirty);}
void InkCanvas::setGaps(const QVariantList &s){if(gaps_==s)return;gaps_=s;emit gapsChanged();placeParts();update();}
double InkCanvas::gapHeight()const{double h=0;for(const auto &g:gaps_)h+=g.toMap()["h"].toDouble();return h;}
QList<InkCanvas::Part> InkCanvas::parts()const{
 QList<Part> out;const double tall=sheetHeight();double from=0,by=0;
 for(const auto &v:gaps_){const auto g=v.toMap();const double cut=qBound(from,g["y"].toDouble()*tall,tall);out.append({from,cut,by});from=cut;by+=g["h"].toDouble();}
 out.append({from,tall,by});return out;
}
double InkCanvas::toSheet(double y)const{const auto all=parts();for(const auto &p:all)if(y<p.to+p.by||&p==&all.last())return qMax(p.from,y-p.by);return y;}
double InkCanvas::fromSheet(double y)const{const auto all=parts();for(const auto &p:all)if(y<p.to||&p==&all.last())return y+p.by;return y;}
bool InkCanvas::inGap(double y)const{const auto all=parts();for(int i=0;i+1<all.size();i++)if(y>=all[i].to+all[i].by&&y<all[i+1].from+all[i+1].by)return true;return false;}
class SheetPart:public QQuickPaintedItem{
public:
 double from=0;explicit SheetPart(InkCanvas *sheet):QQuickPaintedItem(sheet),sheet_(sheet){setAntialiasing(true);setZ(-1);}
 void paint(QPainter *p)override{p->translate(0,-from);sheet_->draw(p);}
private:InkCanvas *sheet_;
};
void InkCanvas::placeParts(){
 QList<Part> all;if(!gaps_.isEmpty())for(const auto &p:parts())if(p.to-p.from>=.5)all.append(p);
 while(shown_.size()>all.size())delete shown_.takeLast();while(shown_.size()<all.size())shown_.append(new SheetPart(this));
 for(int i=0;i<all.size();i++){auto *part=static_cast<SheetPart*>(shown_[i]);part->from=all[i].from;part->setPosition({0,all[i].from+all[i].by});part->setSize({width(),all[i].to-all[i].from});part->update();}
 setFlag(ItemHasContents,gaps_.isEmpty());
}
void InkCanvas::geometryChange(const QRectF &now,const QRectF &was){QQuickPaintedItem::geometryChange(now,was);if(now.size()!=was.size())placeParts();}
void InkCanvas::repaint(const QRect &sheet){
 if(gaps_.isEmpty()){if(sheet.isEmpty())update();else update(sheet);return;}
 for(auto *item:shown_){auto *part=static_cast<SheetPart*>(item);if(sheet.isEmpty()){part->update();continue;}const auto here=QRectF(sheet).translated(0,-part->from).toAlignedRect().intersected(part->boundingRect().toAlignedRect());if(!here.isEmpty())part->update(here);}
}
QSize InkCanvas::rasterSize()const{
 QSize pixels(qMax(1,int(width())),qMax(1,int(sheetHeight()+.001)));
 if(qint64(pixels.width())*pixels.height()>8000000)pixels.scale(2800,2800,Qt::KeepAspectRatio);
 return pixels;
}
QRect InkCanvas::previewDamage()const{
 if(previewBounds_.isEmpty()||previewPixels_.isEmpty())return {};
 qreal sx=width()/previewPixels_.width(),sy=sheetHeight()/previewPixels_.height();
 return QRectF(previewBounds_.x()*sx,previewBounds_.y()*sy,previewBounds_.width()*sx,previewBounds_.height()*sy).toAlignedRect().intersected(QRectF(0,0,width(),sheetHeight()).toAlignedRect());
}
void InkCanvas::clearPreview(){preview_=QImage();pencil_.reset();previewBounds_=QRect();previewPixels_=QSize();previewFallback_=false;}
QRect InkCanvas::stampPreview(const QVariantMap &point,const QVariantMap *previous,const QSize &pixels){
 const auto pos=[&](const QVariantMap &m){return QPointF(m.value("x").toDouble()*pixels.width(),m.value("y").toDouble()*pixels.height());};
 const auto screen=[&](const QRect &part){const double sx=width()/pixels.width(),sy=sheetHeight()/pixels.height();return QRectF(part.x()*sx,part.y()*sy,part.width()*sx,part.height()*sy).toAlignedRect().intersected(QRectF(0,0,width(),sheetHeight()).toAlignedRect());};
 if(activeTool_=="pencil"){
  // The same line the page will keep, so nothing changes when the pen is lifted.
  if(!pencil_||pencil_->page()!=pixels){clearPreview();previewPixels_=pixels;pencil_=std::make_unique<Graphite::Line>(activeWidth_,pixels,activeColor_);}
  try{const auto part=pencil_->add(pending_,96);previewBounds_=pencil_->box();return part.isEmpty()?QRect():screen(part);}
  catch(...){clearPreview();previewFallback_=true;return {};}
 }
 const auto w=activeWidth_*qMin(pixels.width(),pixels.height());
 const auto radius=[&](const QVariantMap &m){return qMax(.5,w*qMax(.2,1.5*m.value("pressure").toDouble()))/2;};
 const bool marker=activeTool_=="highlighter";const QPointF b=pos(point),a=previous?pos(*previous):b;
 const double pad=(marker?w/2:qMax(radius(point),previous?radius(*previous):0.))+2;
 const QRect dirty=QRectF(a,b).normalized().adjusted(-pad,-pad,pad,pad).toAlignedRect().intersected(QRect(QPoint(0,0),pixels));
 if(dirty.isEmpty())return {};
 // Grow the transparent preview in 128px tiles only around the active stroke.
 // A tap does not allocate a full tablet-sized second page.
 constexpr int tile=128;
 auto tiles=QRect(QPoint(dirty.left()/tile*tile,dirty.top()/tile*tile),QPoint(((dirty.right()/tile)+1)*tile-1,((dirty.bottom()/tile)+1)*tile-1)).intersected(QRect(QPoint(0,0),pixels));
 if(previewPixels_!=pixels){clearPreview();previewPixels_=pixels;}
 if(!previewBounds_.contains(dirty)){
  const QRect bounds=previewBounds_.united(tiles);
  QImage next(bounds.size(),QImage::Format_ARGB32_Premultiplied);
  if(next.isNull()){clearPreview();previewFallback_=true;return {};}
  next.fill(Qt::transparent);
  if(!preview_.isNull()){QPainter copy(&next);copy.drawImage(previewBounds_.topLeft()-bounds.topLeft(),preview_);}
  preview_=std::move(next);
  previewBounds_=bounds;
 }
 // Opaque here. Opacity is applied only when compositing, so overlapping
 // samples cannot darken a single pass.
 {
  QPainter p(&preview_);p.translate(-previewBounds_.topLeft());p.setRenderHint(QPainter::Antialiasing);
  if(marker){ // Apply alpha once at composition, not once per overlap.
   p.setPen(QPen(activeColor_,qMax(.5,w),Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));
   p.drawLine(a,b==a?b+QPointF(.01,0):b);
  }else{
   const double rb=radius(point),ra=previous?radius(*previous):rb;
   QPainterPath path;path.setFillRule(Qt::WindingFill);path.addEllipse(b,rb,rb);
   if(previous){path.addEllipse(a,ra,ra);const auto delta=b-a;const auto len=std::hypot(delta.x(),delta.y());if(len>0){QPointF n(delta.y()/len,-delta.x()/len);path.addPolygon(QPolygonF{a+n*ra,b+n*rb,b-n*rb,a-n*ra});path.closeSubpath();}}
   p.fillPath(path,activeColor_);
  }
 }
 return screen(dirty);
}
void InkCanvas::paint(QPainter *p){draw(p);}
void InkCanvas::draw(QPainter *p){
 const QSize pixels=rasterSize();const QSizeF dim(pixels);
 if(cacheDirty_||settled_.size()!=pixels){
  settled_=QImage(pixels,QImage::Format_RGB32);settled_.fill(Qt::white);cachedStrokeCount_=0;
  QPainter c(&settled_);c.setRenderHint(QPainter::Antialiasing);
  if(background_.isNull())PagePaint::paper(c,dim,paper_,paperMeta_);else c.drawImage(QRectF(QPointF(0,0),dim),background_);
  PagePaint::objects(c,dim,objects_);
  for(auto v:strokes_)if(!erased_.contains(v.toMap()["id"].toString()))PagePaint::stroke(c,dim,v.toMap());
  cachedStrokeCount_=strokes_.size();cacheDirty_=false;
 }else if(cachedStrokeCount_<strokes_.size()){
  QPainter c(&settled_);c.setRenderHint(QPainter::Antialiasing);
  for(int i=cachedStrokeCount_;i<strokes_.size();i++)PagePaint::stroke(c,dim,strokes_[i].toMap());
  cachedStrokeCount_=strokes_.size();
 }
 const double tall=sheetHeight();p->drawImage(QRectF(0,0,width(),tall),settled_);
 if(active_&&!pending_.isEmpty()&&activeTool_!="erase"){
  // Responsive preview rasterizes only the new segment on sample. All exact
  // normalized points survive; final persistence/export still uses PagePaint.
  if(!previewFallback_&&(previewPixels_!=pixels||preview_.isNull()&&!pencil_)){
   clearPreview();QVariantMap previous;for(int i=0;i<pending_.size();i++){auto m=pending_[i].toMap();stampPreview(m,i?&previous:nullptr,pixels);if(previewFallback_||pencil_)break;previous=m;}
  }
  if(previewFallback_)PagePaint::stroke(*p,QSizeF(width(),tall),{{"tool",activeTool_},{"color",activeColor_.name()},{"width",activeWidth_},{"points",pending_}});
  else if(const QImage &line=pencil_?pencil_->image():preview_;!line.isNull()){
   const qreal sx=width()/pixels.width(),sy=tall/pixels.height();
   p->save();if(activeTool_=="highlighter")p->setOpacity(.30);
   p->drawImage(QRectF(previewBounds_.x()*sx,previewBounds_.y()*sy,previewBounds_.width()*sx,previewBounds_.height()*sy),line);
   p->restore();
  }
 }
}
void InkCanvas::start(QPointF p,double pressure,bool stylus,double tilt){
 if(!editable_||width()<=0||sheetHeight()<=0||inGap(p.y()))return;
 active_=true;tablet_=stylus;pending_.clear();erased_.clear();clearPreview();activeTool_=tool_;activeColor_=color_;activeWidth_=activeTool_=="highlighter"?14./qMin(paperWidth_,paperHeight_):1.8*1.6/1.5/qMin(paperWidth_,paperHeight_);if(activeTool_!="erase")activeWidth_*=qBound(.2,widthFactor_,5.);sample(p,pressure,stylus,tilt);
}
void InkCanvas::sample(QPointF p,double pressure,bool stylus,double tilt){
 if(!active_||width()<=0||sheetHeight()<=0)return;const double tall=sheetHeight();p.setY(toSheet(p.y()));double x=qBound(0.,p.x()/width(),1.),y=qBound(0.,p.y()/tall,1.);
 if(activeTool_=="erase"){
  const auto distance=[&](QPointF a,QPointF b){QPointF ab=b-a,ap=p-a;double den=QPointF::dotProduct(ab,ab),t=den?qBound(0.,QPointF::dotProduct(ap,ab)/den,1.):0.;auto d=p-(a+t*ab);return std::hypot(d.x(),d.y());};
  bool changed=false;
  for(auto v:strokes_){auto s=v.toMap();auto id=s["id"].toString();if(erased_.contains(id))continue;auto points=s["points"].toList();QPointF prev;for(int i=0;i<points.size();i++){auto m=points[i].toMap();QPointF cur(m["x"].toDouble()*width(),m["y"].toDouble()*tall);if(distance(i?prev:cur,cur)<qMax(10.,width()*.012)){erased_.append(id);cacheDirty_=true;changed=true;break;}prev=cur;}}
  if(changed)repaint();
 }else if(pending_.size()<250000){
  const double stored=stylus?(.4+1.2*qBound(0.,pressure,1.))/1.6:1./1.6;
  QVariantMap point{{"x",x},{"y",y},{"pressure",stored}};
  if(activeTool_=="pencil"){
   point["pressure"]=stylus?qBound(0.,pressure,1.):.5;
   point["tilt"]=qRound(100*qBound(0.,tilt,1.));
  }
  const bool hadPrevious=!pending_.isEmpty();QVariantMap previous=hadPrevious?pending_.last().toMap():QVariantMap();
  pending_.append(point);if(previewFallback_){repaint();return;}const auto pixels=rasterSize();
  if((!previewPixels_.isEmpty()&&previewPixels_!=pixels)||(preview_.isNull()&&!pencil_&&hadPrevious)){clearPreview();repaint();return;}
  const auto dirty=stampPreview(point,hadPrevious?&previous:nullptr,pixels);if(!dirty.isEmpty())repaint(dirty);else if(!pencil_)repaint();
 }
}
void InkCanvas::finish(){
 if(!active_)return;active_=false;const auto dirty=previewDamage();const bool fallback=previewFallback_;
 if(activeTool_=="erase"){if(!erased_.isEmpty())emit erasureFinished(erased_);cacheDirty_=true;}
 else if(!pending_.isEmpty())emit strokeFinished({{"tool",activeTool_},{"color",activeColor_.name()},{"width",activeWidth_},{"points",pending_}});
 pending_.clear();erased_.clear();clearPreview();if(activeTool_=="erase"||cacheDirty_||fallback||dirty.isEmpty())repaint();else repaint(dirty);
}
bool InkCanvas::event(QEvent *e){
 if(e->type()==QEvent::TabletPress||e->type()==QEvent::TabletMove||e->type()==QEvent::TabletRelease){
  // The raw device and Qt may report the same frames. Never start or
  // finish the same pen stroke through both paths when evdev is active.
  if(rawInput_){e->accept();return true;}
  auto *t=static_cast<QTabletEvent*>(e);
  const auto tilt=std::min(1.,std::hypot(t->xTilt(),t->yTilt())/60.);
  if(e->type()==QEvent::TabletPress)beginStylus(t->position(),t->pressure(),tilt);
  else if(e->type()==QEvent::TabletMove)moveStylus(t->position(),t->pressure(),tilt);
  else endStylus();
  e->accept();return true;
 }
 return QQuickPaintedItem::event(e);
}
void InkCanvas::mousePressEvent(QMouseEvent *e){if(!mouseDrawing_||active_&&tablet_){e->ignore();return;}start(e->position(),.5,false);e->setAccepted(active_);}
void InkCanvas::mouseMoveEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}sample(e->position(),.5,false);e->accept();}
void InkCanvas::mouseReleaseEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}finish();e->accept();}
