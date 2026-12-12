import { exec, writeTextFile } from "herdr";

// Keep diagram contents out of process arguments and avoid argv size limits.
// D2 reads stdin so local imports still resolve against the document folder.
export async function compile(source,cwd,args,timeout) {
  const temp=await exec("/usr/bin/mktemp",["-d","/tmp/d2-studio.XXXXXXXX"]);
  if (temp.code!==0) throw new Error(temp.stderr.trim() || "Could not prepare D2 input.");
  const dir=temp.stdout.trim(), input=dir+"/input.d2";
  try {
    await writeTextFile(input,source,null);
    const result=await exec("sh",["-c",'file=$1; shift; exec d2 "$@" < "$file"',"d2-studio",input,...args],{cwd,timeout});
    if (result.code===127) throw new Error("D2 was not found. Install it with brew install d2 and restart Herdr with d2 on PATH.");
    if (result.code!==0) throw new Error((result.stderr||result.stdout).trim() || "D2 compilation failed.");
  } finally {
    await exec("/bin/rm",["-f",input]);
    await exec("/bin/rmdir",[dir]);
  }
}
