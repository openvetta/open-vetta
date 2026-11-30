args=("$@")
dirs=()
# Vetta supplies the command's PATH via --setenv. Its probe uses only the FHS tools.
while (( $# >= 3 )) && [[ $1 != -- ]]; do
  if [[ $1 == --setenv ]]; then
    if [[ $2 == PATH ]]; then
      mapfile -d : -t dirs < <(printf '%s:' "$3")
      break
    fi
    shift 2
  fi
  shift
done

roots=("$VETTA_FHSENV")
for dir in "${dirs[@]}"; do
  [[ -d $dir ]] || continue
  path=$(realpath -e -- "$dir")
  if [[ $path == "$NIX_STORE_DIR"/* ]]; then
    roots+=("$path")
  fi
done

closure=$(nix-store --store auto --query --requisites "${roots[@]}")
mounts=()
while IFS= read -r path; do
  mounts+=(--ro-bind "$path" "$path")
done <<< "$closure"
exec bwrap "${mounts[@]}" "${args[@]}"
