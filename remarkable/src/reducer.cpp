#include "reducer.h"
#include "reducers_bundle.h"
#include "wire.h"
#include <QUrl>
#include <QUrlQuery>
#include <QJsonDocument>
#include <QQmlEngine>
#include <QSet>
#include <QDateTime>
#include <QMap>
#include <cmath>
#include <stdexcept>
QVariantMap ReducerPlatform::parseUrl(const QString &text) const {
 if(text.size()>4096||text.contains(QChar(0))||text.contains('\\'))return {{"valid",false}};
 QUrl u(text,QUrl::StrictMode);
 if(!u.isValid()||u.scheme()!="https"||u.host().isEmpty()||!u.userInfo().isEmpty())return {{"valid",false}};
 if(u.path().isEmpty())u.setPath("/");
 QUrlQuery q(u);QVariantMap query;QStringList keys;
 for(auto v:q.queryItems(QUrl::FullyDecoded)){keys.append(v.first);if(!query.contains(v.first))query[v.first]=v.second;}
 QString origin="https://"+u.host(QUrl::FullyEncoded);if(u.port(-1)!=-1&&u.port()!=443)origin+=":"+QString::number(u.port());
 return {{"valid",true},{"href",u.toString(QUrl::FullyEncoded)},{"hostname",u.host()},{"username",u.userName()},{"password",u.password()},{"protocol","https:"},{"origin",origin},{"pathname",u.path(QUrl::FullyEncoded)},{"keys",keys},{"query",query}};
}
QString ReducerPlatform::uuid()const{return Wire::uuid();}
Reducer::Reducer(){
 QQmlEngine::setObjectOwnership(&platform_,QQmlEngine::CppOwnership);
 engine_.globalObject().setProperty("__somPlatform",engine_.newQObject(&platform_));
 auto init=engine_.evaluate(QString::fromUtf8(SoMReducersSource),"som-shared-reducers.js");
 if(init.isError())throw std::runtime_error(("Shared reducer initialization failed: "+init.toString()).toStdString());
 auto fn=[&](const QString &name){auto val=engine_.evaluate("(function(input){return JSON.stringify(SoMShared."+name+"(JSON.parse(input)));})");if(!val.isCallable())throw std::runtime_error("Cannot bind shared reducer");return val;};
 meeting_=fn("meetingDisplay");workspaces_=fn("workspaces");art_=fn("welcomeArt");notebooks_=fn("newNotebooks");lines_=fn("textLines");split_=fn("splitText");both_=fn("keepBoth");template_=fn("folderTemplate");space_=fn("space");
 doc_=fn("reduceEvents");folders_=fn("reduceFolders");folderEvent_=fn("cleanFolderEvent");matches_=engine_.evaluate("(function(input,query){return SoMShared.matchesStudy(JSON.parse(input),query);})");if(!matches_.isCallable())throw std::runtime_error("Cannot bind shared search reducer");
}
QJsonValue Reducer::call(const QJSValue &function,const QJsonValue &arg){
 QJsonDocument json=arg.isArray()?QJsonDocument(arg.toArray()):QJsonDocument(arg.toObject());
 auto ans=function.call({QString::fromUtf8(json.toJson(QJsonDocument::Compact))});
 if(ans.isError())throw std::runtime_error(("Shared reducer rejected records: "+ans.toString()).toStdString());
 auto data=ans.toString().toUtf8();if(data=="null")return {};
 QJsonParseError e;auto out=QJsonDocument::fromJson(data,&e);
 if(e.error!=QJsonParseError::NoError)throw std::runtime_error("Invalid shared reducer result");
 return out.isObject()?QJsonValue(out.object()):QJsonValue(out.array());
}
QJsonObject Reducer::document(const QJsonArray &events){
 // Upload/download and replay are both immutable. Production's mergeEvents
 // checks identity before reduceEvents; retain that same gate here.
 QMap<QString,QJsonObject> unique;QString doc;
 for(auto v:events){auto e=v.toObject();auto id=e["id"].toString(),d=e["docId"].toString();double clock=e["clock"].toDouble(-1);
  if(id.isEmpty()||d.isEmpty()||!std::isfinite(clock)||clock<0||clock>double(QDateTime::currentMSecsSinceEpoch())+7*86400000.||std::floor(clock)!=clock||(!doc.isEmpty()&&doc!=d))throw std::runtime_error("Invalid metadata identity");
  doc=d;if(unique.contains(id)&&unique[id]!=e)throw std::runtime_error("Conflicting immutable metadata ID");unique[id]=e;
 }
 QJsonArray filtered;for(auto e:unique)filtered.append(e);
 return call(doc_,filtered).toObject();
}
QJsonObject Reducer::meetingDisplay(const QJsonObject &records)const{
 return call(meeting_,records).toObject();
}
QJsonArray Reducer::workspaces()const{return call(workspaces_,QJsonObject{}).toArray();}
QJsonArray Reducer::welcomeArt()const{return call(art_,QJsonObject{}).toArray();}
QJsonObject Reducer::newNotebooks(const QJsonObject &request)const{return call(notebooks_,request).toObject();}
QString Reducer::folderTemplate(const QString &folder,const QJsonArray &docs)const{return call(template_,QJsonObject{{"id",folder},{"docs",docs}}).toObject()["template"].toString();}
QJsonArray Reducer::textLines(const QString &text)const{return call(lines_,QJsonObject{{"text",text}}).toArray();}
QJsonObject Reducer::splitText(const QString &text,int line,int at)const{return call(split_,QJsonObject{{"text",text},{"line",line},{"at",at}}).toObject();}
QJsonObject Reducer::keepBoth(const QString &was,const QString &now,const QString &typed,int columns)const{return call(both_,QJsonObject{{"was",was},{"now",now},{"typed",typed},{"columns",columns}}).toObject();}
QJsonObject Reducer::space(const QJsonObject &request)const{return call(space_,request).toObject();}
QJsonArray Reducer::folders(const QJsonArray &events){return call(folders_,events).toArray();}
QJsonObject Reducer::folderEvent(const QJsonObject &event){return call(folderEvent_,event).toObject();}

QByteArray Reducer::folderBytes(const QJsonObject &event){
 auto ans=folderEvent_.call({QString::fromUtf8(QJsonDocument(event).toJson(QJsonDocument::Compact))});
 if(ans.isError()||!ans.isString())throw std::runtime_error("Invalid canonical folder event");
 return ans.toString().toUtf8();
}

bool Reducer::matches(const QJsonObject &doc,const QString &query)const{
 auto ans=matches_.call({QString::fromUtf8(QJsonDocument(doc).toJson(QJsonDocument::Compact)),query});
 if(ans.isError())return false;return ans.toBool();
}
