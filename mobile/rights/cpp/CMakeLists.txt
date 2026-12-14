cmake_minimum_required(VERSION 3.18.1)
project("sxvault" LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(
    sxvault
    SHARED
    sx_vault_crypto.cpp
)

find_library(log-lib log)

target_compile_options(sxvault PRIVATE -O2 -Wall -Wextra -fstack-protector-strong)
target_link_libraries(sxvault ${log-lib})