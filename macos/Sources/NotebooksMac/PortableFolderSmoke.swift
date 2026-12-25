import Foundation
enum PortableFolderSmoke{
 static func run()throws->[String:Any]{
  let fm=FileManager.default,root=fm.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
  try fm.createDirectory(at:root,withIntermediateDirectories:false);defer{try? fm.removeItem(at:root)}
  enum Failure:Error{case invalid}
  func require(_ value:Bool)throws{if !value{throw Failure.invalid}}
  func throwsError(_ work:()throws->Void)throws{var failed=false;do{try work()}catch{failed=true};try require(failed)}
  let missing=try PortableMeetingFolder.resolve(root,create:false);try require(missing["status"] as? String=="missing")
  let created=try PortableMeetingFolder.resolve(root,create:true);guard let identity=created["workspaceId"] as? String else{throw Failure.invalid}
  let reopened=try PortableMeetingFolder.resolve(root,create:false);try require(reopened["workspaceId"] as? String==identity)
  try throwsError{try PortableMeetingFolder.validate(root,String(repeating:"0",count:64))}
  let scope=String(repeating:"a",count:64),id=UUID().uuidString.lowercased(),other=UUID().uuidString.lowercased()
  let data=Data([0,1,2,3]),hash=PortableMeetingFolder.digest(data),prefix="somws~r~"+scope+"~"+id+"~"
  let chunk=root.appendingPathComponent(prefix+"0000.bin~"+hash),unrelated=root.appendingPathComponent("somws~r~"+scope+"~"+other+"~0000.bin~"+hash)
  try data.write(to:chunk);try data.write(to:unrelated)
  try throwsError{_ = try PortableMeetingFolder.erase(root,workspace:identity,scope:scope,id:id)}
  try require(fm.fileExists(atPath:chunk.path))
  let tomb=PortableMeetingFolder.tombstone(scope,id),tombURL=root.appendingPathComponent(prefix+"deleted.json~"+PortableMeetingFolder.digest(tomb))
  try tomb.write(to:tombURL)
  let bad=root.appendingPathComponent(prefix+"0001.bin~"+String(repeating:"0",count:64));try data.write(to:bad)
  try throwsError{_ = try PortableMeetingFolder.erase(root,workspace:identity,scope:scope,id:id)}
  try require(fm.fileExists(atPath:chunk.path));try fm.removeItem(at:bad)
  let count=try PortableMeetingFolder.erase(root,workspace:identity,scope:scope,id:id);try require(count==1)
  try require(!fm.fileExists(atPath:chunk.path)&&fm.fileExists(atPath:unrelated.path)&&fm.fileExists(atPath:tombURL.path))
  let retry=try PortableMeetingFolder.erase(root,workspace:identity,scope:scope,id:id);try require(retry==0)
  let conflict=root.appendingPathComponent("som-notebooks-workspace-v1 conflicted.json");try data.write(to:conflict)
  try throwsError{_ = try PortableMeetingFolder.resolve(root,create:true)};try fm.removeItem(at:conflict)
  let legacy=root.appendingPathComponent("legacy",isDirectory:true);try fm.createDirectory(at:legacy,withIntermediateDirectories:false);try data.write(to:legacy.appendingPathComponent("somws~legacy"))
  let status=try PortableMeetingFolder.resolve(legacy,create:true);try require(status["status"] as? String=="legacy" && !fm.fileExists(atPath:legacy.appendingPathComponent(PortableMeetingFolder.markerName).path))
  return ["portable":true,"sameIdentity":true,"tombstoneRequired":true,"integrityChecked":true,"scopePreserved":true,"retryIdempotent":true,"conflictsRejected":true,"legacyUntouched":true]
 }
}
