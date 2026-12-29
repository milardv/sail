#!/bin/bash
# tools/mosaic.sh nom1 nom2 nom3 nom4 : mosaïque 2x2 dans raw/shots/m.png
cd "$(dirname "$0")/../raw/shots" && ffmpeg -loglevel error -y -i $1.png -i $2.png -i $3.png -i $4.png -filter_complex "[0][1]hstack[a];[2][3]hstack[b];[a][b]vstack,scale=1900:-1" m.png
