#include "drive.h"
#include "wire.h"
#include "workspace.h"
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QEventLoop>
#include <QUrlQuery>
#include <QJsonArray>
#include <QJsonDocument>
#include <QDirIterator>
#include <QSaveFile>
#include <QDateTime>
#include <QFile>
#include <QRegularExpression>
#include <QMap>
#include <stdexcept>
#include <functional>
namespace {
void check(bool condition,const char *s){if(!condition)throw std::runtime_error(s);}
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
QJsonObject object(const QByteArray &b){QJsonParseError e;auto d=QJsonDocument::fromJson(b,&e);check(e.error==QJsonParseError::NoError&&d.isObject(),"Invalid service response");return d.object();}
QString queryEscape(const QString &s){auto t=s;t.replace("\\","\\\\").replace("'","\\'");return t;}
QUrl url(QString path,std::initializer_list<std::pair<QString,QString>> entries={}){QUrl u(path);QUrlQuery q;for(auto entry:entries)q.addQueryItem(entry.first,entry.second);u.setQuery(q);return u;}
struct Http {
 QNetworkAccessManager manager;QAtomicInt &cancel;
 struct Response{int code;QByteArray body;};
 Response send(const QUrl &u,const QByteArray &verb,const QByteArray &data={},const QByteArray &token={},const QByteArray &content="application/json",qsizetype cap=2*1024*1024){
  check(!cancel.loadAcquire(),"Cancelled");check(u.scheme()=="https"&&(u.host()=="oauth2.googleapis.com"||u.host()=="www.googleapis.com"),"Untrusted service URL");
  QNetworkRequest r(u);r.setTransferTimeout(30000);r.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);if(!token.isEmpty())r.setRawHeader("Authorization","Bearer "+token);r.setHeader(QNetworkRequest::ContentTypeHeader,content);
  auto *reply=manager.sendCustomRequest(r,verb,data);QEventLoop loop;QTimer timer;timer.setInterval(100);QByteArray bytes;bool oversized=false;
  QObject::connect(&timer,&QTimer::timeout,reply,[&]{if(cancel.loadAcquire())reply->abort();});
  QObject::connect(reply,&QNetworkReply::readyRead,reply,[&]{bytes+=reply->readAll();if(bytes.size()>cap){oversized=true;reply->abort();}});
  QObject::connect(reply,&QNetworkReply::finished,&loop,&QEventLoop::quit);timer.start();if(!reply->isFinished())loop.exec();timer.stop();bytes+=reply->readAll();
  int status=reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();delete reply;
  check(!cancel.loadAcquire(),"Cancelled");check(!oversized&&bytes.size()<=cap,"Service response too large");check(status>0,"Network or TLS failure; saved strokes retained");return {status,bytes};
 }
 QJsonObject get(const QUrl &u,const QString &token){auto r=send(u,"GET",{},token.toUtf8());check(r.code==200,"Drive request failed; reconnect and retry");return object(r.body);}
 QJsonObject form(const QUrl &u,std::initializer_list<std::pair<QString,QString>> fields){QUrlQuery q;for(auto f:fields)q.addQueryItem(f.first,f.second);auto r=send(u,"POST",q.query(QUrl::FullyEncoded).toUtf8(),{},"application/x-www-form-urlencoded");return object(r.body);}
};
QJsonArray list(Http &http,QString token,QString q,QString fields){
 QString page;QJsonArray all;for(int i=0;i<200;i++){auto item=http.get(url("https://www.googleapis.com/drive/v3/files",{{"q",q},{"fields","nextPageToken,files("+fields+")"},{"pageSize","1000"},{"pageToken",page},{"spaces","drive"}}),token);
  for(auto f:item["files"].toArray()){all.append(f);check(all.size()<=100000,"Drive inventory exceeds safe limit");}page=item["nextPageToken"].toString();if(page.isEmpty())return all;}
 throw std::runtime_error("Drive inventory exceeds safe limit");
}
QString account(Http &h,const QString &token){auto a=h.get(url("https://www.googleapis.com/drive/v3/about",{{"fields","user(permissionId)"}}),token)["user"].toObject()["permissionId"].toString();check(!a.isEmpty(),"Cannot identify Google account");return a;}
QString root(Http &h,const QString &token,const QString &expected={}){
 auto data=list(h,token,"trashed = false and 'root' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='soMWorkspacePrivateV1' and value='1' }","id,name,ownedByMe,shared");
 // Fail closed rather than silently create a duplicate folder when an OAuth
 // client in the wrong project cannot see the existing workspace.
 check(data.size()==1,"Exactly one existing private Notebooks workspace is required. Create it in Notebooks on another device first.");
 auto r=data[0].toObject();QString id=r["id"].toString();check(!id.isEmpty()&&r["ownedByMe"].toBool()&&r["shared"]==false&&(expected.isEmpty()||id==expected),"Private Drive workspace changed or is shared");return id;
}
bool supported(const QString &p){
 auto parts=p.split('/');if(parts.size()<3||!Wire::validId(parts[1])||parts[1].startsWith("pdf-"))return false;
 return (parts[0]=="m"&&parts.size()==3&&parts[2].endsWith(".json")&&Wire::validId(parts[2].chopped(5)))||
 (parts[0]=="i"&&parts.size()==4&&Wire::validId(parts[2])&&QRegularExpression("^[a-f0-9]{32}\\.bin$").match(parts[3]).hasMatch());
}
void verifyContent(const QString &path,const QString &digest,const QByteArray &bytes){
 check(Wire::hash(bytes)==digest,"Private record hash mismatch");auto parts=path.split('/');
 if(parts[0]=="m"){check(bytes.size()<=2*1024*1024,"Metadata too large");auto o=object(bytes);check(o["docId"].toString()==parts[1]&&o["id"].toString()+".json"==parts[2],"Metadata identity mismatch");}
 else{check(parts[3]==digest.left(32)+".bin","Ink path mismatch");for(auto val:Wire::decode(bytes)){auto o=val.toObject();check(o["doc"].toString()==parts[1]&&o["page"].toVariant().toString()==parts[2],"Ink authority mismatch");}}
}
void atomicFile(const QString &path,const QByteArray &bytes){QSaveFile f(path);check(f.open(QIODevice::WriteOnly)&&f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)&&f.write(bytes)==bytes.size()&&f.commit(),"Could not persist private record");}
void adopt(const QString &base,const QString &scope){
 const QString local=base+"/local",prefix="adopt-"+scope+"-",dest=base+"/account-"+scope;
 QDir().mkpath(dest);QFile::setPermissions(dest,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 // Rename into an account-specific staging namespace first. On a crash
 // subsequent sign-in can only recover this batch for the same authority.
 if(QDir(local).exists()&&!QDir(local).entryList(QDir::Files|QDir::NoDotAndDotDot).isEmpty())
   check(QDir().rename(local,base+"/"+prefix+Wire::uuid()),"Cannot safely bind local notebooks");
 QDir().mkpath(local);QFile::setPermissions(local,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 for(const auto &batch:QDir(base).entryList({prefix+"*"},QDir::Dirs|QDir::NoDotAndDotDot)){
  QDirIterator it(base+"/"+batch,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
  while(it.hasNext()){QFile f(it.next());auto n=QFileInfo(f).fileName();auto fields=Wire::parsePhysical(n);check(fields.size()==2&&supported(fields[0])&&f.open(QIODevice::ReadOnly),"Unexpected local file; original kept");auto data=f.readAll();verifyContent(fields[0],fields[1],data);QString path=dest+"/"+n;if(QFile::exists(path)){QFile old(path);check(old.open(QIODevice::ReadOnly)&&old.readAll()==data,"Local notebook collision");}else atomicFile(path,data);}
  // Keep account-specific backups, never adopt them to another account.
 }
}
bool editableMetadata(const QString &dest,const QString &doc){
 QDirIterator it(dest,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);bool created=false;
 while(it.hasNext()){QFile f(it.next());auto entry=Wire::parsePhysical(QFileInfo(f).fileName());if(entry.size()!=2||!entry[0].startsWith("m/"+doc+"/"))continue;if(!f.open(QIODevice::ReadOnly))return false;
  auto e=object(f.readAll()),p=e["payload"].toObject();auto k=e["kind"].toString();
  if(k=="create"){if(p["type"]!="notebook"||p.contains("course")||p.contains("archiveCourse"))return false;created=true;}
  else if(k=="patch"){for(const auto &key:p.keys())if(!QStringList{"title","provider","pageMeta"}.contains(key))return false;}
  else if(!QStringList{"page-add","page-delete","page-template","page-move"}.contains(k))return false;
 }
 return created;
}

}
Drive::Drive(Workspace *w,const QString &base,QObject *parent):QObject(parent),workspace_(w),base_(base){
 QFile config(base+"/device-oauth.json");if(config.open(QIODevice::ReadOnly)){auto d=QJsonDocument::fromJson(config.readAll()).object();auto c=d["installed"].isObject()?d["installed"].toObject():d;clientId_=c["client_id"].toString();clientSecret_=c["client_secret"].toString();}
 timer_.setInterval(45000);connect(&timer_,&QTimer::timeout,this,&Drive::sync);timer_.start();
}
Drive::~Drive(){cancelled_.storeRelease(1);if(worker_){worker_->wait();delete worker_;}}
void Drive::connectDrive(){if(!configured()||connected()||busy())return;start(true);}
void Drive::sync(){if(connected()&&!busy()&&workspace_->active().isEmpty())start(false);}
void Drive::disconnectDrive(){cancelled_.storeRelease(1);disconnectPending_=true;if(!busy())finish();}
void Drive::finish(){if(worker_){worker_->deleteLater();worker_=nullptr;}if(disconnectPending_){account_.clear();rootId_.clear();access_.clear();refresh_.clear();code_.clear();url_.clear();disconnectPending_=false;status_="Disconnected. Account notebooks remain isolated.";workspace_->switchRoot(base_+"/local");}emit changed();}
void Drive::start(bool signIn){
 cancelled_.storeRelease(0);status_=signIn?"Preparing sign-in…":"Syncing private notebooks…";code_.clear();url_.clear();
 const QString oldAccount=account_,oldRoot=rootId_,oldAccess=access_,oldRefresh=refresh_,id=clientId_,secret=clientSecret_,base=base_;
 worker_=QThread::create([=,this](){
  auto post=[this](std::function<void()> f){QMetaObject::invokeMethod(this,[this,f]{if(!cancelled_.loadAcquire())f();},Qt::QueuedConnection);};
  try{
   Http h{{},cancelled_};QString token=oldAccess,refresh=oldRefresh,acct=oldAccount,folder=oldRoot;
   if(signIn){
    auto code=h.form(QUrl("https://oauth2.googleapis.com/device/code"),{{"client_id",id},{"scope","openid email profile https://www.googleapis.com/auth/drive.file"}});
    QString dc=code["device_code"].toString(),uc=code["user_code"].toString(),vu=code["verification_url"].toString();check(!dc.isEmpty()&&!uc.isEmpty()&&QUrl(vu).scheme()=="https","Google device authorization failed");
    post([this,uc,vu]{code_=uc;url_=vu;status_="Open the address on your phone; enter the code.";emit changed();});
    int interval=qBound(5,code["interval"].toInt(5),60);auto expiry=QDateTime::currentMSecsSinceEpoch()+qint64(qBound(30,code["expires_in"].toInt(900),1800))*1000;
    while(QDateTime::currentMSecsSinceEpoch()<expiry&&!cancelled_.loadAcquire()){
      for(int i=0;i<interval*10&&!cancelled_.loadAcquire();i++)QThread::msleep(100);
      auto result=h.form(QUrl("https://oauth2.googleapis.com/token"),{{"client_id",id},{"client_secret",secret},{"device_code",dc},{"grant_type","urn:ietf:params:oauth:grant-type:device_code"}});
      token=result["access_token"].toString();if(!token.isEmpty()){refresh=result["refresh_token"].toString();break;}
      auto error=result["error"].toString();if(error=="slow_down")interval=qMin(60,interval+5);else check(error=="authorization_pending","Sign-in declined or expired");
    }
    check(!token.isEmpty()&&!cancelled_.loadAcquire(),"Sign-in expired");
   }else if(!refresh.isEmpty()){
    auto r=h.form(QUrl("https://oauth2.googleapis.com/token"),{{"client_id",id},{"client_secret",secret},{"refresh_token",refresh},{"grant_type","refresh_token"}});token=r["access_token"].toString();check(!token.isEmpty(),"Session expired; sign in again");
   }
   auto actual=account(h,token);check(acct.isEmpty()||actual==acct,"Google account changed; sync stopped");acct=actual;
   folder=root(h,token,folder);
   const QString scope=Wire::hash((acct+"\n"+folder).toUtf8());const QString dest=base+"/account-"+scope;
   // Bind the local namespace once, only following account/root verification.
   // Editor is disabled during first sign-in (library entry only).
   // Adoption happens after successful metadata retrieval.
   QDir().mkpath(dest);QMap<QString,QJsonObject> remote;
   auto files=list(h,token,"trashed = false and '"+queryEscape(folder)+"' in parents and name contains 'wk1-'","id,name,size,ownedByMe,shared");
   for(auto v:files){auto f=v.toObject();auto parsed=Wire::parsePhysical(f["name"].toString());if(parsed.size()!=2||!supported(parsed[0]))continue;check(f["ownedByMe"].toBool()&&f["shared"]==false,"A private workspace file is shared or not owned by you");if(remote.contains(parsed[0]))check(remote[parsed[0]]["name"]==f["name"],"Conflicting immutable Drive records");else remote[parsed[0]]=f;}
   for(int phase=0;phase<2;phase++)for(auto it=remote.begin();it!=remote.end();++it){
    if((it.key().startsWith("m/")?0:1)!=phase)continue;
    if(phase==1&&!editableMetadata(dest,it.key().split('/')[1]))continue;
    const auto f=it.value();auto path=it.key(),name=f["name"].toString();auto parsed=Wire::parsePhysical(name);QString target=dest+"/"+name;
    if(QFile::exists(target)){QFile existing(target);check(existing.open(QIODevice::ReadOnly),"Cached record unavailable");verifyContent(path,parsed[1],existing.readAll());continue;}
    const auto fid=QString::fromLatin1(QUrl::toPercentEncoding(f["id"].toString()));auto meta=h.get(url("https://www.googleapis.com/drive/v3/files/"+fid,{{"fields","id,name,size,parents,ownedByMe,shared,trashed"}}),token);
    check(meta["name"]==f["name"]&&meta["parents"].toArray().contains(folder)&&meta["ownedByMe"].toBool()&&meta["shared"]==false&&meta["trashed"]==false,"Private Drive file moved or shared");auto r=h.send(url("https://www.googleapis.com/drive/v3/files/"+fid,{{"alt","media"}}),"GET",{},token.toUtf8(),{},path.startsWith("m/")?2*1024*1024:64*1024*1024+6);
    check(r.code==200,"Drive download failed");verifyContent(path,parsed[1],r.body);atomicFile(target,r.body);
   }
   if(signIn){
     adopt(base,scope);
     // A later upload failure must not make adopted documents disappear.
     post([this,acct,folder,token,refresh,dest]{account_=acct;rootId_=folder;access_=token;refresh_=refresh;code_.clear();url_.clear();workspace_->switchRoot(dest);status_="Signed in; uploading private notes…";emit changed();});
   }
   // Only upload local records missing in this exact verified private folder.
   // The local journal is immutable; an existing remote path must match
   // exact bytes and a conflicting identity stops all further uploads.
   QDirIterator local(dest,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
   while(local.hasNext()){QFile f(local.next());auto n=QFileInfo(f).fileName();auto parsed=Wire::parsePhysical(n);if(parsed.size()!=2||!supported(parsed[0]))continue;
    if(remote.contains(parsed[0])){check(remote[parsed[0]]["name"].toString()==n,"Conflicting immutable Drive record");continue;}
    if(!editableMetadata(dest,parsed[0].split('/')[1]))continue;
    check(f.open(QIODevice::ReadOnly)&&f.size()<=64*1024*1024+6,"Cannot read local journal");auto data=f.readAll();verifyContent(parsed[0],parsed[1],data);check(data.size()<=5*1024*1024,"Large upload pending; supported resumable upload required");
    check(root(h,token,folder)==folder&&account(h,token)==acct,"Account or root changed during sync");
    QByteArray boundary="som_"+Wire::uuid().toUtf8();auto header=json({{"name",n},{"parents",QJsonArray{folder}},{"mimeType","application/octet-stream"}});
    QByteArray body="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+header+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n"+data+"\r\n--"+boundary+"--\r\n";
    auto r=h.send(url("https://www.googleapis.com/upload/drive/v3/files",{{"uploadType","multipart"},{"fields","id,name,size,ownedByMe,shared"}}),"POST",body,token.toUtf8(),"multipart/related; boundary="+boundary);
    check(r.code==200||r.code==201,"Drive upload failed; local copy retained");auto receipt=object(r.body);check(receipt["name"].toString()==n&&receipt["ownedByMe"].toBool()&&receipt["shared"]==false&&receipt["size"].toString().toLongLong()==data.size(),"Drive receipt mismatch");
   }
   post([this,acct,folder,token,refresh,dest]{account_=acct;rootId_=folder;access_=token;refresh_=refresh;code_.clear();url_.clear();status_="Private Drive synced";workspace_->switchRoot(dest);emit changed();});
  }catch(const std::exception &e){QString msg=QString::fromUtf8(e.what());post([this,msg]{status_=msg;code_.clear();url_.clear();emit changed();});}
 });
 connect(worker_,&QThread::finished,this,&Drive::finish);worker_->start();emit changed();
}
